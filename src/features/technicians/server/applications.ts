import "server-only";

import { FieldValue, type Timestamp } from "firebase-admin/firestore";

import { looksLikeId, matchesSearch, phoneForms } from "@/features/admin/filters";
import { adminLinks } from "@/features/admin/links";
import { assertAdmin, type AdminActor } from "@/features/admin/server/actor";
import { recordAudit } from "@/features/admin/server/audit";
import { setRoleClaim } from "@/features/auth/server/claims";
import { assertActiveCategoryIds } from "@/features/catalogue/server/repository";
import type { CurrentUser } from "@/features/auth/server/dal";
import { isOwnedPath } from "@/features/users/server/profile-photo";
import { preparePhoneChange } from "@/features/users/server/phone-index";
import { adminAuth, adminDb, adminStorage } from "@/lib/firebase/admin";
import { collections, storagePaths } from "@/lib/firestore/collections";
import type { CustomerDoc, TechnicianApplicationDoc, TechnicianDoc } from "@/lib/firestore/models";
import { AuthError, UserFacingError } from "@/lib/errors";
import { resolveCursor, scanPage } from "@/lib/firestore/paging";
import { PAGE_SIZE, type Page, type PageRequest } from "@/lib/pagination";
import { assertTransition } from "@/lib/state-machine";

import {
  ALLOWED_DOCUMENT_TYPES,
  MAX_DOCUMENT_BYTES,
  type ReviewApplicationInput,
  type TechnicianApplicationInput,
} from "../schemas";
import { notify, notifyAdmins } from "@/features/notifications/server/notify";

import {
  applicationStatusLabels,
  applicationTransitions,
  resubmittableStatuses,
  technicianApplicationStatuses,
  type TechnicianApplicationStatus,
} from "../types";

/** Serialisable view for pages (Timestamps → ISO strings). */
export type TechnicianApplicationView = Omit<
  TechnicianApplicationDoc,
  "submittedAt" | "reviewedAt" | "updatedAt"
> & { submittedAt: string; reviewedAt: string | null; updatedAt: string };

function toView(data: TechnicianApplicationDoc): TechnicianApplicationView {
  const iso = (t: Timestamp | null | undefined) => (t ? t.toDate().toISOString() : null);
  return {
    ...data,
    submittedAt: iso(data.submittedAt as unknown as Timestamp) ?? new Date(0).toISOString(),
    reviewedAt: iso(data.reviewedAt as unknown as Timestamp | null),
    updatedAt: iso(data.updatedAt as unknown as Timestamp) ?? new Date(0).toISOString(),
  };
}

const applicationsRef = () => adminDb().collection(collections.technicianApplications);

export async function getApplication(uid: string): Promise<TechnicianApplicationView | null> {
  const snap = await applicationsRef().doc(uid).get();
  return snap.exists ? toView(snap.data() as TechnicianApplicationDoc) : null;
}

export const technicianExists = async (uid: string): Promise<boolean> =>
  (await adminDb().collection(collections.technicians).doc(uid).get()).exists;

/** Each document must be the uploader's own file, of an allowed type and size. */
export async function verifyDocuments(uid: string, paths: string[]): Promise<string[]> {
  const unique = [...new Set(paths)];
  const prefix = storagePaths.technicianDocumentPrefix(uid);
  const bucket = adminStorage().bucket();
  for (const path of unique) {
    if (!isOwnedPath(path, prefix)) {
      throw new UserFacingError("One of your documents can't be used. Please upload it again.");
    }
    const file = bucket.file(path);
    const [exists] = await file.exists();
    if (!exists) throw new UserFacingError("A document upload is missing. Please upload it again.");
    const [metadata] = await file.getMetadata();
    if (
      !ALLOWED_DOCUMENT_TYPES.includes(metadata.contentType as (typeof ALLOWED_DOCUMENT_TYPES)[number]) ||
      Number(metadata.size ?? 0) > MAX_DOCUMENT_BYTES
    ) {
      throw new UserFacingError("Documents must be PDF, JPG, PNG or WebP files under 10 MB.");
    }
  }
  return unique;
}

/**
 * Creates (or resubmits after rejection) the caller's application. It never
 * grants any privilege: the applicant stays a customer until an admin approves.
 */
export async function submitApplication(
  user: CurrentUser,
  input: TechnicianApplicationInput,
): Promise<void> {
  if (user.role !== "customer") {
    throw new AuthError(
      user.role === "technician"
        ? "Your technician account is already active."
        : "This account type can't apply as a technician.",
      403,
    );
  }
  // Authoritative check — never a client-supplied flag.
  const record = await adminAuth().getUser(user.uid);
  if (!record.email || !record.emailVerified) {
    throw new UserFacingError("Add and verify an email address before applying.");
  }
  const verifiedEmail = record.email.toLowerCase();

  // Only categories that are active in Firestore right now can be offered.
  await assertActiveCategoryIds(input.serviceCategoryIds);
  const documentPaths = await verifyDocuments(user.uid, input.qualificationDocumentPaths);
  const db = adminDb();
  const userRef = db.collection(collections.customers).doc(user.uid);
  const appRef = applicationsRef().doc(user.uid);
  let submission = 1;

  await db.runTransaction(async (tx) => {
    const [userSnap, appSnap] = await Promise.all([tx.get(userRef), tx.get(appRef)]);
    if (!userSnap.exists) throw new AuthError("Your profile could not be found.", 403);
    const photoURL = userSnap.get("photoURL") as string | null;
    if (!photoURL) throw new UserFacingError("Add a profile photo before applying.", "photo");

    let submissionCount = 1;
    if (appSnap.exists) {
      const current = appSnap.get("applicationStatus") as TechnicianApplicationStatus;
      if (!resubmittableStatuses.includes(current)) {
        throw new UserFacingError("You already have an application in progress.");
      }
      assertTransition(applicationTransitions, current, "pending", "applicant");
      submissionCount = (appSnap.get("submissionCount") ?? 1) + 1;
    }

    const applyPhone = await preparePhoneChange(
      db,
      tx,
      user.uid,
      userSnap.get("phoneNumber") ?? null,
      input.phoneNumber,
    );

    const now = FieldValue.serverTimestamp();
    tx.set(appRef, {
      uid: user.uid,
      displayName: input.fullName,
      email: verifiedEmail,
      phoneNumber: input.phoneNumber,
      photoURL,
      professionalIntroduction: input.professionalIntroduction,
      yearsOfExperience: input.yearsOfExperience,
      serviceCategoryIds: input.serviceCategoryIds,
      skills: input.skills,
      qualifications: input.qualifications || null,
      serviceAreas: input.serviceAreas,
      district: input.district,
      city: input.city,
      qualificationDocumentPaths: documentPaths,
      applicationStatus: "pending",
      submissionCount,
      submittedAt: now,
      reviewedAt: null,
      reviewedBy: null,
      rejectionReason: null,
      requestedInformation: null,
      updatedAt: now,
    } satisfies Record<keyof TechnicianApplicationDoc, unknown>);
    tx.update(userRef, { displayName: input.fullName, phoneNumber: input.phoneNumber, updatedAt: now });
    applyPhone();
    notify(tx, user.uid, {
      type: "account",
      title: "We've received your technician application",
      body: "Our team checks every application by hand. You'll hear from us here when there's a decision.",
      link: "/technician/application",
      entity: { type: "application", id: user.uid },
    });
    submission = submissionCount;
  });
  await notifyAdmins(`application:${user.uid}:${submission}`, {
    type: "admin_alert",
    title: submission > 1 ? "A technician application was sent again" : "New technician application",
    body: `${input.fullName}, ${input.city}`,
    link: `/admin/technician-applications/${user.uid}`,
    entity: { type: "application", id: user.uid },
  });
}

/**
 * Admin decision. Approval atomically promotes the user to `technician` and
 * creates their technician profile; the custom claim follows immediately after.
 */
export async function reviewApplication(
  reviewer: CurrentUser,
  input: ReviewApplicationInput,
): Promise<void> {
  if (reviewer.role !== "admin") throw new AuthError("Only administrators can review applications.", 403);
  if (reviewer.uid === input.applicantUid) {
    throw new AuthError("You can't review your own application.", 403);
  }

  const db = adminDb();
  const appRef = applicationsRef().doc(input.applicantUid);
  const customerRef = db.collection(collections.customers).doc(input.applicantUid);
  const techRef = db.collection(collections.technicians).doc(input.applicantUid);
  const adminRef = db.collection(collections.admins).doc(input.applicantUid);

  await db.runTransaction(async (tx) => {
    const [appSnap, customerSnap, techSnap, adminSnap] = await tx.getAll(appRef, customerRef, techRef, adminRef);
    if (!appSnap.exists) throw new UserFacingError("Application not found.");
    const app = appSnap.data() as TechnicianApplicationDoc;
    if (input.submission !== undefined && input.submission !== app.submissionCount) {
      throw new UserFacingError("This application was sent again after you opened it. Refresh and check the new version.");
    }
    assertTransition(applicationTransitions, app.applicationStatus, input.decision, "admin");

    const now = FieldValue.serverTimestamp();
    tx.update(appRef, {
      applicationStatus: input.decision,
      reviewedAt: now,
      reviewedBy: reviewer.uid,
      rejectionReason: input.decision === "rejected" ? input.rejectionReason ?? null : null,
      requestedInformation: input.decision === "info_requested" ? input.requestedInformation ?? null : null,
      updatedAt: now,
    });
    // Each decision replaces the one before on the application itself; the log keeps them all.
    recordAudit(tx, reviewer, {
      action: `application_${input.decision}`,
      target: { type: "application", id: input.applicantUid, label: app.displayName, link: adminLinks.application(input.applicantUid) },
      reason:
        input.decision === "rejected"
          ? input.rejectionReason
          : input.decision === "info_requested"
            ? input.requestedInformation
            : input.approvalNote,
      changes: [
        { field: "Status", from: applicationStatusLabels[app.applicationStatus], to: applicationStatusLabels[input.decision] },
        { field: "Submission", from: null, to: `#${app.submissionCount}` },
      ],
    });

    if (input.decision !== "approved") {
      if (input.decision !== "under_review") {
        notify(tx, input.applicantUid, {
          type: "account",
          title:
            input.decision === "info_requested"
              ? "Your technician application needs more documents"
              : `Technician application: ${applicationStatusLabels[input.decision].toLowerCase()}`,
          body: (input.decision === "info_requested" ? input.requestedInformation : input.rejectionReason) ?? "",
          link: "/technician/application",
          entity: { type: "application", id: input.applicantUid },
        });
      }
      return;
    }

    if (!customerSnap.exists || customerSnap.get("accountStatus") !== "active") {
      throw new UserFacingError("The applicant's customer account is not active.");
    }
    if (techSnap.exists || adminSnap.exists) {
      throw new UserFacingError("Only customer accounts can be promoted to technician.");
    }
    const customer = customerSnap.data() as CustomerDoc;
    // The technician account lives in its own collection; the customer record
    // (addresses, history) is kept but no longer decides the role.
    tx.create(techRef, {
      uid: input.applicantUid,
      accountStatus: "active",
      displayName: app.displayName,
      email: customer.email,
      phoneNumber: app.phoneNumber,
      photoURL: customer.photoURL ?? app.photoURL,
      photoPath: customer.photoPath ?? null,
      bio: app.professionalIntroduction,
      categoryIds: app.serviceCategoryIds,
      servicesByCategory: {},
      serviceDistricts: app.serviceAreas,
      skills: app.skills,
      yearsOfExperience: app.yearsOfExperience,
      district: app.district,
      city: app.city,
      // Copied from what the admin reviewed; the technician completes the rest.
      qualifications: app.qualifications,
      languages: [],
      certifications: [],
      documentPaths: [],
      workingDays: [],
      workingHours: null,
      unavailableDates: [],
      travelRadiusKm: null,
      baseVisitFeeLkr: null,
      availability: "offline",
      verificationStatus: "approved",
      suspension: null,
      // No reviews or jobs yet: never pre-filled.
      ratingAverage: 0,
      ratingCount: 0,
      ratingCounts: [0, 0, 0, 0, 0],
      completedJobs: 0,
      approvedAt: now,
      approvedBy: reviewer.uid,
      createdAt: now,
      updatedAt: now,
    } satisfies Record<keyof Omit<TechnicianDoc, "baseLocation" | "lastUrgentAcceptedAt">, unknown>);
    notify(tx, input.applicantUid, {
      type: "account",
      title: "You're approved as a Handy Ceylon technician",
      body: "Complete your profile and set your working hours so customers can book you.",
      link: "/technician/profile",
      entity: { type: "application", id: input.applicantUid },
    });
  });

  if (input.decision === "approved") {
    // Firestore is already authoritative for server checks; the claim lets
    // Security Rules recognise the technician once their token refreshes.
    await setRoleClaim(input.applicantUid, "technician");
  }
}

export type ApplicationFilters = { status: TechnicianApplicationStatus | null; q: string | null; rawQ: string | null };
const SEARCH_SCAN_LIMIT = 1_000;

/** Applications, newest submission first, a page at a time. Every word of a search must match. */
export async function listApplications(
  actor: AdminActor,
  filters: ApplicationFilters,
  page: PageRequest,
  pageSize = PAGE_SIZE,
): Promise<Page<TechnicianApplicationView>> {
  assertAdmin(actor);
  if (!page.after && looksLikeId(filters.q, filters.rawQ)) {
    const found = await getApplication(filters.rawQ!);
    if (found) return { items: [found], nextAfter: null, partial: false };
  }
  const query = filters.status ? applicationsRef().where("applicationStatus", "==", filters.status) : applicationsRef();
  return scanPage({
    query: query.orderBy("submittedAt", "desc"),
    after: await resolveCursor(applicationsRef(), page.after),
    pageSize,
    batchSize: filters.q ? 100 : undefined,
    maxScan: filters.q ? SEARCH_SCAN_LIMIT : undefined,
    keep: (docs) =>
      docs.map((d) => {
        const a = d.data() as TechnicianApplicationDoc;
        const text = [d.id, a.displayName, a.email, ...phoneForms(a.phoneNumber), a.city, a.district, ...a.skills];
        return matchesSearch(text, filters.q) ? toView(a) : null;
      }),
  });
}

export async function countApplicationsByStatus(actor: AdminActor): Promise<Record<TechnicianApplicationStatus, number>> {
  assertAdmin(actor);
  const counts = await Promise.all(
    technicianApplicationStatuses.map(async (status) => {
      const agg = await applicationsRef().where("applicationStatus", "==", status).count().get();
      return [status, agg.data().count] as const;
    }),
  );
  return Object.fromEntries(counts) as Record<TechnicianApplicationStatus, number>;
}
