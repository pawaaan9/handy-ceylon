import "server-only";

import { createHash, randomUUID } from "node:crypto";

import { FieldValue, Timestamp } from "firebase-admin/firestore";

import { snapshotAddress } from "@/features/addresses/server/repository";
import { adminLinks } from "@/features/admin/links";
import { assertAdmin, type AdminActor } from "@/features/admin/server/actor";
import { recordAudit } from "@/features/admin/server/audit";
import { allOrFirstError, copyAndInspect, deleteFolder } from "@/features/attachments/server/store";
import { sniffMediaType } from "@/features/attachments/types";
import { isPastDeadline } from "@/features/bookings/eligibility";
import { aboutRequest, customerLinks, technicianLinks } from "@/features/bookings/server/shared";
import { serviceRequestTransitions } from "@/features/bookings/state-machine";
import type { BookingMode } from "@/features/bookings/types";
import { getSelectableService } from "@/features/catalogue/server/repository";
import { notify } from "@/features/notifications/server/notify";
import { adminDb, adminStorage } from "@/lib/firebase/admin";
import { collections, docIds, isOwnedPath, storagePaths, subcollections } from "@/lib/firestore/collections";
import type {
  RequestAttachment,
  ServiceRequestDoc,
  ServiceRequestEventDoc,
  ServiceRequestPrivateDoc,
} from "@/lib/firestore/models";
import { UserFacingError } from "@/lib/errors";
import { resolveCursor, scanPage } from "@/lib/firestore/paging";
import { PAGE_SIZE, type Page, type PageRequest } from "@/lib/pagination";
import { assertTransition, canTransition } from "@/lib/state-machine";

import {
  attachmentKind,
  validateAttachmentFile,
  type AttachmentInput,
  type CancelServiceRequestInput,
  type CreateServiceRequestInput,
} from "../schemas";
import { MAX_OPEN_REQUESTS, MAX_VIDEOS, requestLifetimeHours, requestStatusLabels, type StoredCancellationReason } from "../types";
import type { RequestDetailView, RequestSummaryView } from "../views";

/**
 * Service requests are written only here, with the Admin SDK. The customer id
 * always comes from the verified session; status, technician and counters are
 * set by the server and Security Rules deny every client write.
 */
const requestsRef = () => adminDb().collection(collections.serviceRequests);
const privateRef = (requestId: string) =>
  requestsRef().doc(requestId).collection(subcollections.requestPrivate).doc(docIds.requestPrivateDetails);
const historyRef = (requestId: string) =>
  requestsRef().doc(requestId).collection(subcollections.requestHistory);

const NOT_FOUND = "This request could not be found.";

const submittedMessages: Record<BookingMode, string> = {
  urgent: "verified technicians near you can now accept it.",
  quote_visit: "technicians who cover your area can now offer a visit.",
  quote_online: "technicians who cover your area can now send you a quotation.",
};

/**
 * Server-derived document id. The same customer + submission key always maps
 * to the same request, so double-clicks and network retries can't create
 * duplicates, and one customer's key can never address another's request.
 */
export function requestIdFor(uid: string, submissionKey: string): string {
  return createHash("sha256").update(`${uid}:${submissionKey}`).digest("base64url").slice(0, 24);
}

/**
 * Copies each upload from the customer's draft folder, which they can still
 * change, into the request's server-owned folder and checks the copy: its
 * size, and the type its contents show. Nothing comes from the client.
 */
async function storeAttachments(draftPrefix: string, mediaPrefix: string, inputs: AttachmentInput[]): Promise<RequestAttachment[]> {
  const results = await Promise.allSettled(
    inputs.map(async ({ storagePath: draftPath, name }): Promise<RequestAttachment> => {
      if (!isOwnedPath(draftPath, draftPrefix)) {
        throw new UserFacingError(`"${name}" can't be used. Please upload it again.`, "attachments");
      }
      const storagePath = mediaPrefix + draftPath.slice(draftPrefix.length);
      const copy = await copyAndInspect(draftPath, storagePath, sniffMediaType);
      if (!copy) throw new UserFacingError(`"${name}" is missing. Please upload it again.`, "attachments");
      const contentType = copy.contentType ?? "";
      const problem = validateAttachmentFile({ type: contentType, size: copy.sizeBytes });
      if (problem) throw new UserFacingError(`"${name}": ${problem}`, "attachments");
      return { storagePath, contentType, sizeBytes: copy.sizeBytes, kind: attachmentKind(contentType)!, name };
    }),
  );
  const attachments = allOrFirstError(results);
  if (attachments.filter((a) => a.kind === "video").length > MAX_VIDEOS) {
    throw new UserFacingError(`Attach up to ${MAX_VIDEOS} videos.`, "attachments");
  }
  return attachments;
}

/** Creates the request, or returns the one this submission key already created. */
export async function createServiceRequest(
  uid: string,
  input: CreateServiceRequestInput,
): Promise<{ id: string; created: boolean }> {
  const db = adminDb();
  const ref = requestsRef().doc(requestIdFor(uid, input.submissionKey));

  const existing = await ref.get();
  if (existing.exists) return { id: ref.id, created: false };

  const service = await getSelectableService(input.serviceId);
  if (service.categoryId !== input.categoryId) {
    throw new UserFacingError("This service isn't part of the selected category.", "serviceId");
  }
  // Throws "not found" for anyone else's address: it's read from the caller's own folder.
  const address = await snapshotAddress(uid, input.addressId);
  const draftPrefix = storagePaths.requestDraftPrefix(uid, input.submissionKey);
  // Names of its own for this attempt: a double submit can't replace files the first one has checked.
  const mediaPrefix = `${storagePaths.requestMediaPrefix(ref.id)}${randomUUID().slice(0, 8)}-`;

  const save = (attachments: RequestAttachment[]) => db.runTransaction(async (tx) => {
    const [snap, open] = await Promise.all([
      tx.get(ref),
      tx.get(
        requestsRef()
          .where("customerId", "==", uid)
          .where("status", "==", "open")
          .select()
          .limit(MAX_OPEN_REQUESTS),
      ),
    ]);
    if (snap.exists) return false;
    if (open.size >= MAX_OPEN_REQUESTS) {
      throw new UserFacingError(
        `You have ${MAX_OPEN_REQUESTS} open requests. Cancel one or wait for a response before adding another.`,
      );
    }

    const now = FieldValue.serverTimestamp();
    const expiresAt = Timestamp.fromMillis(Date.now() + requestLifetimeHours[input.mode] * 3_600_000);
    tx.create(ref, {
      customerId: uid,
      mode: input.mode,
      status: "open",
      categoryId: service.categoryId,
      serviceId: service.id,
      catalogue: {
        categoryName: service.categoryName,
        serviceName: service.name,
        subcategoryName: service.subcategoryName,
      },
      addressId: input.addressId,
      city: address.city,
      district: address.district,
      title: input.title,
      description: input.description,
      urgency: input.urgency,
      preferredSchedule: input.preferredSchedule,
      measurements: input.measurements,
      siteConditions: input.siteConditions,
      attachments,
      selectedTechnicianId: null,
      acceptedQuotationId: null,
      bookingId: null,
      bookingStatus: null,
      offerCount: 0,
      quotationCount: 0,
      cancellation: null,
      expiresAt,
      createdAt: now,
      updatedAt: now,
    } satisfies Record<keyof ServiceRequestDoc, unknown>);
    tx.create(privateRef(ref.id), {
      address,
      accessInstructions: input.accessInstructions,
    } satisfies ServiceRequestPrivateDoc);
    tx.create(historyRef(ref.id).doc(), {
      from: null,
      to: "open",
      actorId: uid,
      actorRole: "customer",
      note: null,
      at: now,
    } satisfies Record<keyof ServiceRequestEventDoc, unknown>);
    notify(tx, uid, {
      type: "request_submitted",
      title: "We've received your request",
      body: `${input.title}: ${submittedMessages[input.mode]}`,
      link: customerLinks.request(ref.id),
      ...aboutRequest(ref.id),
    });
    return true;
  });

  let created = false;
  try {
    created = await save(await storeAttachments(draftPrefix, mediaPrefix, input.attachments));
  } catch (error) {
    // A double submit may have saved the request and cleared the drafts while this one was
    // reading them, or this one was saved but the answer got lost: then its files stay.
    const saved = (await ref.get()).data() as ServiceRequestDoc | undefined;
    if (!saved) {
      await deleteFolder(mediaPrefix);
      throw error;
    }
    created = saved.attachments.some((a) => a.storagePath.startsWith(mediaPrefix));
  }
  if (!created) await deleteFolder(mediaPrefix);
  // The draft folder is no longer needed (including files removed before submitting).
  await deleteFolder(draftPrefix);
  return { id: ref.id, created };
}

const iso = (t: unknown) => (t as Timestamp | null | undefined)?.toDate().toISOString() ?? new Date(0).toISOString();

function toSummary(id: string, data: ServiceRequestDoc): RequestSummaryView {
  // An open request past its deadline is shown as expired even before it's written back.
  const status = data.status === "open" && isPastDeadline(data.expiresAt) ? "expired" : data.status;
  return {
    id,
    mode: data.mode,
    status,
    title: data.title,
    categoryName: data.catalogue.categoryName,
    serviceName: data.catalogue.serviceName,
    city: data.city,
    district: data.district,
    urgency: data.urgency,
    preferredSchedule: data.preferredSchedule,
    attachmentCount: data.attachments.length,
    bookingId: data.bookingId ?? null,
    bookingStatus: data.bookingStatus ?? null,
    createdAt: iso(data.createdAt),
  };
}

export async function listCustomerRequests(uid: string, limit = 50): Promise<RequestSummaryView[]> {
  const snap = await requestsRef().where("customerId", "==", uid).orderBy("createdAt", "desc").limit(limit).get();
  return snap.docs.map((d) => toSummary(d.id, d.data() as ServiceRequestDoc));
}

/** One page of the customer's requests, newest first. A cursor from another customer's request is ignored. */
export async function listCustomerRequestsPage(
  uid: string,
  page: PageRequest,
  pageSize = PAGE_SIZE,
): Promise<Page<RequestSummaryView>> {
  const cursor = await resolveCursor(requestsRef(), page.after);
  return scanPage({
    query: requestsRef().where("customerId", "==", uid).orderBy("createdAt", "desc"),
    after: cursor && cursor.get("customerId") === uid ? cursor : null,
    pageSize,
    keep: (docs) => docs.map((d) => toSummary(d.id, d.data() as ServiceRequestDoc)),
  });
}

/**
 * Closes an open request whose deadline has passed (status → expired, with an
 * audit event). Safe to call repeatedly; returns true if it expired it now.
 */
export async function expireRequestIfDue(requestId: string): Promise<boolean> {
  const ref = requestsRef().doc(requestId);
  return adminDb().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return false;
    const data = snap.data() as ServiceRequestDoc;
    if (data.status !== "open" || !isPastDeadline(data.expiresAt)) return false;
    assertTransition(serviceRequestTransitions, "open", "expired", "system");
    const now = FieldValue.serverTimestamp();
    tx.update(ref, { status: "expired", updatedAt: now });
    tx.create(historyRef(requestId).doc(), {
      from: "open",
      to: "expired",
      actorId: null,
      actorRole: "system",
      note: "No technician accepted before the deadline.",
      at: now,
    } satisfies Record<keyof ServiceRequestEventDoc, unknown>);
    return true;
  });
}

/** Short-lived links to private request media; null when links can't be signed (e.g. emulators). */
async function attachmentLinks(attachments: RequestAttachment[]) {
  const bucket = adminStorage().bucket();
  return Promise.all(
    attachments.map(async (a) => {
      try {
        const [url] = await bucket.file(a.storagePath).getSignedUrl({
          action: "read",
          expires: Date.now() + 15 * 60 * 1000,
        });
        return { ...a, url };
      } catch {
        return { ...a, url: null };
      }
    }),
  );
}

export type RequestViewer = { uid: string; role: "customer" | "technician" | "admin" };

/**
 * The full request, for its customer, its currently assigned technician or an
 * administrator. Returns null for anyone else, so other users can't tell it exists.
 */
export async function getRequestForViewer(viewer: RequestViewer, requestId: string): Promise<RequestDetailView | null> {
  let snap = await requestsRef().doc(requestId).get();
  if (!snap.exists) return null;
  const allowed =
    viewer.role === "admin" ||
    (viewer.role === "customer"
      ? snap.get("customerId") === viewer.uid
      : snap.get("selectedTechnicianId") === viewer.uid);
  if (!allowed) return null;
  if (snap.get("status") === "open" && isPastDeadline(snap.get("expiresAt"))) {
    await expireRequestIfDue(requestId);
    snap = await requestsRef().doc(requestId).get();
  }
  const data = snap.data() as ServiceRequestDoc;

  const [privateSnap, historySnap, attachments] = await Promise.all([
    privateRef(requestId).get(),
    historyRef(requestId).orderBy("at", "asc").get(),
    attachmentLinks(data.attachments),
  ]);
  const details = privateSnap.data() as ServiceRequestPrivateDoc | undefined;

  return {
    ...toSummary(snap.id, data),
    categoryId: data.categoryId,
    serviceId: data.serviceId,
    subcategoryName: data.catalogue.subcategoryName,
    description: data.description,
    measurements: data.measurements,
    siteConditions: data.siteConditions ?? null,
    address: details?.address ?? null,
    accessInstructions: details?.accessInstructions ?? null,
    attachments,
    cancellation: data.cancellation
      ? {
          by: data.cancellation.by,
          reason: data.cancellation.reason,
          note: data.cancellation.note,
          at: iso(data.cancellation.at),
        }
      : null,
    history: historySnap.docs.map((d) => {
      const e = d.data() as ServiceRequestEventDoc;
      return { from: e.from, to: e.to, actorRole: e.actorRole, note: e.note, at: iso(e.at) };
    }),
    expiresAt: iso(data.expiresAt),
    selectedTechnicianId: data.selectedTechnicianId,
    canCancel:
      viewer.role === "customer" && canTransition(serviceRequestTransitions, data.status, "cancelled", "customer"),
  };
}

/** Returns null for missing requests and for requests owned by anyone else. */
export function getCustomerRequest(uid: string, requestId: string): Promise<RequestDetailView | null> {
  return getRequestForViewer({ uid, role: "customer" }, requestId);
}

type Canceller = { uid: string; role: "customer" | "admin" };

/** Closes an open request; the state machine decides if that's still allowed. */
async function cancelOpenRequest(actor: Canceller, requestId: string, why: { reason: StoredCancellationReason; note: string | null }): Promise<void> {
  const db = adminDb();
  const ref = requestsRef().doc(requestId);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const request = snap.data() as ServiceRequestDoc | undefined;
    if (!request || (actor.role === "customer" && request.customerId !== actor.uid)) throw new UserFacingError(NOT_FOUND);
    const { status, title, customerId } = request;
    if (status === "cancelled") return; // a retried cancellation
    if (status === "assigned") {
      throw new UserFacingError("A technician has already accepted this request. Cancel the job instead.");
    }
    if (!canTransition(serviceRequestTransitions, status, "cancelled", actor.role)) {
      throw new UserFacingError("This request can no longer be cancelled.");
    }
    // Technicians who answered shouldn't keep waiting for a decision.
    const [offers, quotations] = await Promise.all([
      tx.get(ref.collection(subcollections.offers).where("status", "==", "pending")),
      tx.get(
        db.collection(collections.quotations).where("requestId", "==", ref.id).where("status", "==", "submitted"),
      ),
    ]);
    const waiting = new Set([...offers.docs.map((d) => d.id), ...quotations.docs.map((d) => d.get("technicianId") as string)]);
    const now = FieldValue.serverTimestamp();
    const byAdmin = actor.role === "admin";
    tx.update(ref, {
      status: "cancelled",
      cancellation: { by: actor.role, actorId: actor.uid, reason: why.reason, note: why.note, at: now },
      updatedAt: now,
    });
    tx.create(historyRef(ref.id).doc(), {
      from: status,
      to: "cancelled",
      actorId: actor.uid,
      actorRole: actor.role,
      note: why.note,
      at: now,
    } satisfies Record<keyof ServiceRequestEventDoc, unknown>);
    if (byAdmin) {
      recordAudit(tx, actor, {
        action: "request_cancelled",
        target: { type: "request", id: ref.id, label: title, link: adminLinks.request(ref.id) },
        reason: why.note,
        changes: [{ field: "Status", from: requestStatusLabels[status], to: requestStatusLabels.cancelled }],
      });
    }
    notify(tx, customerId, {
      type: "request_cancelled",
      title: byAdmin ? "Handy Ceylon cancelled your request" : "Your request is cancelled",
      body: byAdmin ? `${title}: ${why.note}` : `${title}. Technicians can no longer see it.`,
      link: customerLinks.request(ref.id),
      ...aboutRequest(ref.id),
      ...(byAdmin ? {} : { inAppOnly: true }),
    });
    for (const technicianId of waiting) {
      notify(tx, technicianId, {
        type: "request_cancelled",
        title: byAdmin ? "Handy Ceylon cancelled a request you answered" : "The customer cancelled a request you answered",
        body: title,
        link: technicianLinks.request(ref.id),
        ...aboutRequest(ref.id),
      });
    }
  });
}

/** The customer withdraws their own open request. */
export const cancelServiceRequest = (uid: string, input: CancelServiceRequestInput): Promise<void> =>
  cancelOpenRequest({ uid, role: "customer" }, input.requestId, { reason: input.reason, note: input.note });

/** An administrator closes an open request. The customer is told why. A request with a technician is closed by cancelling the job. */
export async function cancelRequestAsAdmin(actor: AdminActor, input: { requestId: string; reason: string }): Promise<void> {
  assertAdmin(actor);
  await cancelOpenRequest({ uid: actor.uid, role: "admin" }, input.requestId, { reason: "handy_ceylon", note: input.reason });
}
