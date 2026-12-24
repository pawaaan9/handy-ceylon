import "server-only";

import { FieldValue, type Timestamp } from "firebase-admin/firestore";

import { preparePhoneChange } from "@/features/users/server/phone-index";
import { adminAuth, adminDb, adminStorage } from "@/lib/firebase/admin";
import { collections, subcollections } from "@/lib/firestore/collections";
import type {
  BookingDoc,
  ServiceDoc,
  TechnicianApplicationDoc,
  TechnicianCalendarDoc,
  TechnicianDoc,
} from "@/lib/firestore/models";
import { AuthError, UserFacingError } from "@/lib/errors";
import { colomboToday } from "@/lib/dates";
import type { BookingStatus } from "@/features/bookings/types";
import type { TimeSlot } from "@/features/requests/types";

import { compareSlots } from "../availability";
import { profileCompletion, type CompletionItem } from "../completion";
import type {
  TechnicianAboutInput,
  TechnicianContactInput,
  TechnicianCredentialsInput,
  TechnicianScheduleInput,
  TechnicianServicesInput,
} from "../schemas";
import { MAX_PROFILE_DOCUMENTS, type Certification, type Language, type VerificationStatus, type Weekday } from "../types";
import { verifyDocuments } from "./applications";

/**
 * The technician's own profile and schedule. Every write takes the uid from
 * the verified session and changes only the fields its section owns;
 * verification status, role, ratings, job counts and approval details are
 * never written here (Security Rules deny all client writes to technicians/).
 */
const db = () => adminDb();
const technicianRef = (uid: string) => db().collection(collections.technicians).doc(uid);
const calendarRef = (uid: string) => technicianRef(uid).collection(subcollections.technicianCalendar);
const iso = (t: unknown) => (t as Timestamp | null | undefined)?.toDate().toISOString() ?? null;
export const documentName = (path: string) => path.split("/").pop()?.replace(/^\d+-/, "") ?? path;

export type TechnicianProfileView = {
  uid: string;
  displayName: string;
  email: string | null;
  phoneNumber: string | null;
  photoURL: string | null;
  bio: string;
  yearsOfExperience: number;
  city: string;
  district: TechnicianDoc["district"];
  languages: Language[];
  skills: string[];
  categoryIds: string[];
  servicesByCategory: Record<string, string[]>;
  serviceDistricts: TechnicianDoc["serviceDistricts"];
  travelRadiusKm: number | null;
  baseVisitFeeLkr: number | null;
  qualifications: string | null;
  certifications: Certification[];
  /** Uploaded from the profile; the technician may remove these. */
  documents: { path: string; name: string }[];
  /** Reviewed with the application; kept as the verification record. */
  applicationDocuments: { path: string; name: string }[];
  workingDays: Weekday[];
  workingHours: { start: string; end: string } | null;
  /** Upcoming days off only. */
  unavailableDates: string[];
  availability: TechnicianDoc["availability"];
  verificationStatus: VerificationStatus;
  accountStatus: TechnicianDoc["accountStatus"];
  suspension: { reason: string; at: string | null } | null;
  approvedAt: string | null;
  ratingAverage: number;
  ratingCount: number;
  completedJobs: number;
  completion: { percent: number; items: CompletionItem[] };
};

export function toProfileView(uid: string, t: TechnicianDoc, application?: TechnicianApplicationDoc): TechnicianProfileView {
  const today = colomboToday();
  const documents = (t.documentPaths ?? []).map((path) => ({ path, name: documentName(path) }));
  const view: Omit<TechnicianProfileView, "completion"> = {
    uid,
    displayName: t.displayName,
    email: t.email ?? null,
    phoneNumber: t.phoneNumber ?? null,
    photoURL: t.photoURL ?? null,
    bio: t.bio ?? "",
    yearsOfExperience: t.yearsOfExperience ?? 0,
    city: t.city ?? "",
    district: t.district,
    languages: t.languages ?? [],
    skills: t.skills ?? [],
    categoryIds: t.categoryIds ?? [],
    servicesByCategory: t.servicesByCategory ?? {},
    serviceDistricts: t.serviceDistricts ?? [],
    travelRadiusKm: t.travelRadiusKm ?? null,
    baseVisitFeeLkr: t.baseVisitFeeLkr ?? null,
    qualifications: t.qualifications ?? null,
    certifications: t.certifications ?? [],
    documents,
    applicationDocuments: (application?.qualificationDocumentPaths ?? []).map((path) => ({ path, name: documentName(path) })),
    workingDays: t.workingDays ?? [],
    workingHours: t.workingHours ?? null,
    unavailableDates: (t.unavailableDates ?? []).filter((d) => d >= today),
    availability: t.availability ?? "offline",
    verificationStatus: t.verificationStatus,
    accountStatus: t.accountStatus,
    suspension: t.suspension ? { reason: t.suspension.reason, at: iso(t.suspension.at) } : null,
    approvedAt: iso(t.approvedAt),
    ratingAverage: t.ratingAverage ?? 0,
    ratingCount: t.ratingCount ?? 0,
    completedJobs: t.completedJobs ?? 0,
  };
  return {
    ...view,
    completion: profileCompletion({
      ...view,
      yearsOfExperience: t.yearsOfExperience ?? null,
      documentCount: documents.length + view.applicationDocuments.length,
    }),
  };
}

export async function getTechnicianProfileView(uid: string): Promise<TechnicianProfileView | null> {
  const [techSnap, appSnap] = await db().getAll(
    technicianRef(uid),
    db().collection(collections.technicianApplications).doc(uid),
  );
  if (!techSnap.exists) return null;
  return toProfileView(uid, techSnap.data() as TechnicianDoc, appSnap.data() as TechnicianApplicationDoc | undefined);
}

const PROFILE_MISSING = "Your technician profile could not be found.";

/** Read-modify-write of the caller's own profile in a transaction. */
async function updateOwnProfile(
  uid: string,
  build: (tech: TechnicianDoc) => Partial<TechnicianDoc> | Promise<Partial<TechnicianDoc>>,
): Promise<void> {
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(technicianRef(uid));
    if (!snap.exists) throw new AuthError(PROFILE_MISSING, 403);
    const fields = await build(snap.data() as TechnicianDoc);
    tx.update(snap.ref, { ...fields, updatedAt: FieldValue.serverTimestamp() });
  });
}

export async function updateTechnicianAbout(uid: string, input: TechnicianAboutInput): Promise<void> {
  await updateOwnProfile(uid, () => ({
    bio: input.bio,
    yearsOfExperience: input.yearsOfExperience,
    district: input.district,
    city: input.city,
    languages: input.languages,
    skills: input.skills,
  }));
}

/**
 * Categories must be active right now, and every specific service must be
 * active and belong to one of the chosen categories. Stored per category so
 * matching can tell "all services" (no entry) from a narrowed list.
 */
export async function updateTechnicianServices(uid: string, input: TechnicianServicesInput): Promise<void> {
  const categoryIds = [...new Set(input.categoryIds)];
  const serviceIds = [...new Set(input.serviceIds)];
  const categorySnaps = await db().getAll(...categoryIds.map((id) => db().collection(collections.serviceCategories).doc(id)));
  if (categorySnaps.some((s) => !s.exists || s.get("active") !== true)) {
    throw new UserFacingError("One of the selected categories is no longer available.", "categoryIds");
  }
  const serviceSnaps = serviceIds.length
    ? await db().getAll(...serviceIds.map((id) => db().collection(collections.services).doc(id)))
    : [];
  const servicesByCategory: Record<string, string[]> = {};
  for (const snap of serviceSnaps) {
    const service = snap.data() as ServiceDoc | undefined;
    if (!service || service.active !== true || !categoryIds.includes(service.categoryId)) {
      throw new UserFacingError("Choose services only from your selected categories.", "serviceIds");
    }
    (servicesByCategory[service.categoryId] ??= []).push(snap.id);
  }
  await updateOwnProfile(uid, () => ({
    categoryIds,
    servicesByCategory,
    serviceDistricts: input.serviceDistricts,
    travelRadiusKm: input.travelRadiusKm,
    baseVisitFeeLkr: input.baseVisitFeeLkr,
  }));
}

export async function updateTechnicianCredentials(uid: string, input: TechnicianCredentialsInput): Promise<void> {
  await updateOwnProfile(uid, () => ({
    qualifications: input.qualifications,
    certifications: input.certifications,
  }));
}

export async function updateTechnicianSchedule(uid: string, input: TechnicianScheduleInput): Promise<void> {
  await updateOwnProfile(uid, () => ({
    workingDays: input.workingDays,
    workingHours: input.workingHours,
    unavailableDates: input.unavailableDates,
  }));
}

/**
 * Name and mobile number. The phone index keeps numbers unique; the
 * customer record the technician started with is kept in step.
 */
export async function updateTechnicianContact(uid: string, input: TechnicianContactInput): Promise<void> {
  const techRef = technicianRef(uid);
  const customerRef = db().collection(collections.customers).doc(uid);
  await db().runTransaction(async (tx) => {
    const [techSnap, customerSnap] = await tx.getAll(techRef, customerRef);
    if (!techSnap.exists) throw new AuthError(PROFILE_MISSING, 403);
    const applyPhone = await preparePhoneChange(db(), tx, uid, techSnap.get("phoneNumber") ?? null, input.phoneNumber);
    const now = FieldValue.serverTimestamp();
    tx.update(techRef, { displayName: input.fullName, phoneNumber: input.phoneNumber, updatedAt: now });
    if (customerSnap.exists) {
      tx.update(customerRef, { displayName: input.fullName, phoneNumber: input.phoneNumber, updatedAt: now });
    }
    applyPhone();
  });
  await adminAuth().updateUser(uid, { displayName: input.fullName });
}

/** Adds the technician's own uploads (re-checked on the server) to their private documents. */
export async function addTechnicianDocuments(uid: string, paths: string[]): Promise<void> {
  const verified = await verifyDocuments(uid, paths);
  await updateOwnProfile(uid, (tech) => {
    const next = [...new Set([...(tech.documentPaths ?? []), ...verified])];
    if (next.length > MAX_PROFILE_DOCUMENTS) {
      throw new UserFacingError(`You can keep up to ${MAX_PROFILE_DOCUMENTS} documents on your profile.`);
    }
    return { documentPaths: next };
  });
}

/** Removes one profile document and deletes the file. Application documents can't be removed here. */
export async function removeTechnicianDocument(uid: string, path: string): Promise<void> {
  await updateOwnProfile(uid, (tech) => {
    const current = tech.documentPaths ?? [];
    if (!current.includes(path)) throw new UserFacingError("That document isn't on your profile.");
    return { documentPaths: current.filter((p) => p !== path) };
  });
  await adminStorage().bucket().file(path).delete().catch(() => {});
}

/** Short-lived links for the owner to open their own private documents. Administrators use documents.ts. */
export async function signDocumentLinks(paths: string[]): Promise<{ path: string; name: string; url: string | null }[]> {
  const bucket = adminStorage().bucket();
  return Promise.all(
    paths.map(async (path) => {
      try {
        const [url] = await bucket.file(path).getSignedUrl({ action: "read", expires: Date.now() + 10 * 60 * 1000 });
        return { path, name: documentName(path), url };
      } catch {
        return { path, name: documentName(path), url: null };
      }
    }),
  );
}

// ── Calendar ────────────────────────────────────────────────────────────────

export type UpcomingVisitView = {
  date: string;
  timeSlot: TimeSlot;
  bookingId: string;
  title: string;
  serviceName: string;
  city: string;
  district: string;
  status: BookingStatus | null;
};

/** Booked Technician Visit slots from today on, in time order, with their job summary. */
export async function listUpcomingVisits(uid: string, limit = 60): Promise<UpcomingVisitView[]> {
  const snap = await calendarRef(uid).where("date", ">=", colomboToday()).orderBy("date").limit(limit).get();
  if (snap.empty) return [];
  const entries = snap.docs.map((d) => d.data() as TechnicianCalendarDoc);
  const bookingSnaps = await db().getAll(
    ...[...new Set(entries.map((e) => e.bookingId))].map((id) => db().collection(collections.bookings).doc(id)),
  );
  const bookings = new Map(bookingSnaps.filter((s) => s.exists).map((s) => [s.id, s.data() as BookingDoc]));
  return entries
    .map((e) => {
      const b = bookings.get(e.bookingId);
      return {
        date: e.date,
        timeSlot: e.timeSlot,
        bookingId: e.bookingId,
        title: b?.summary.title ?? "Visit",
        serviceName: b?.summary.serviceName ?? "",
        city: b?.summary.city ?? "",
        district: b?.summary.district ?? "",
        status: b?.status ?? null,
      };
    })
    .filter((v) => v.status !== "cancelled")
    .sort(compareSlots);
}
