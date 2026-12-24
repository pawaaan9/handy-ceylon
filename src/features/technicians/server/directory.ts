import "server-only";

import type { Timestamp } from "firebase-admin/firestore";

import { adminDb } from "@/lib/firebase/admin";
import { collections } from "@/lib/firestore/collections";
import type { TechnicianDoc } from "@/lib/firestore/models";
import { resolveCursor, scanPage } from "@/lib/firestore/paging";
import { PAGE_SIZE, type Page, type PageRequest } from "@/lib/pagination";

import { matchesDirectoryFilters, worksOn, type DirectoryFilters } from "../directory";
import type { Certification, Language, Weekday } from "../types";

/**
 * What customers may see about a technician. Built field by field from the
 * profile — phone, email, documents, suspension details and admin notes are
 * never included. Ratings, job counts and availability are the stored values.
 */
export type DirectoryTechnicianView = {
  uid: string;
  displayName: string;
  photoURL: string | null;
  approvedAt: string | null;
  bio: string;
  yearsOfExperience: number;
  city: string;
  district: string;
  languages: Language[];
  skills: string[];
  categoryIds: string[];
  /** Specific services per category; a category with none listed covers all its services. */
  servicesByCategory: Record<string, string[]>;
  serviceDistricts: string[];
  travelRadiusKm: number | null;
  /** The usual visit fee the technician set; their offer states the actual fee. */
  baseVisitFeeLkr: number | null;
  qualifications: string | null;
  certifications: Certification[];
  workingDays: Weekday[];
  workingHours: { start: string; end: string } | null;
  online: boolean;
  /** For a date filter: whether their schedule has them working that day (null = hours not set). */
  worksOnDate: boolean | null;
  ratingAverage: number;
  ratingCount: number;
  completedJobs: number;
};


const db = () => adminDb();
const technicians = () => db().collection(collections.technicians);
const iso = (t: unknown) => (t as Timestamp | null | undefined)?.toDate().toISOString() ?? null;

/** Listed only while approved and active — a suspended technician disappears immediately. */
const isListed = (t: TechnicianDoc) => t.verificationStatus === "approved" && t.accountStatus === "active";

function toDirectoryView(uid: string, t: TechnicianDoc, date: string | null): DirectoryTechnicianView {
  return {
    uid,
    displayName: t.displayName,
    photoURL: t.photoURL ?? null,
    approvedAt: iso(t.approvedAt),
    bio: t.bio ?? "",
    yearsOfExperience: t.yearsOfExperience ?? 0,
    city: t.city,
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
    workingDays: t.workingDays ?? [],
    workingHours: t.workingHours ?? null,
    online: t.availability === "online",
    worksOnDate: date ? worksOn(t, date) : null,
    ratingAverage: t.ratingCount ? (t.ratingAverage ?? 0) : 0,
    ratingCount: t.ratingCount ?? 0,
    completedJobs: t.completedJobs ?? 0,
  };
}

/** One page of approved, active technicians matching the filters, alphabetically. */
export async function listDirectory(
  filters: DirectoryFilters,
  page: PageRequest,
  pageSize = PAGE_SIZE,
): Promise<Page<DirectoryTechnicianView>> {
  let query = technicians().where("verificationStatus", "==", "approved");
  if (filters.categoryId) query = query.where("categoryIds", "array-contains", filters.categoryId);
  return scanPage({
    query: query.orderBy("displayName"),
    after: await resolveCursor(technicians(), page.after),
    pageSize,
    batchSize: Math.max(pageSize + 1, 40),
    keep: (docs) =>
      docs.map((d) => {
        const t = d.data() as TechnicianDoc;
        return isListed(t) && matchesDirectoryFilters(t, filters) ? toDirectoryView(d.id, t, filters.date) : null;
      }),
  });
}

/** A listed technician's public profile, or null (unknown, pending, suspended…). */
export async function getDirectoryTechnician(uid: string): Promise<DirectoryTechnicianView | null> {
  const snap = await technicians().doc(uid).get();
  if (!snap.exists) return null;
  const t = snap.data() as TechnicianDoc;
  return isListed(t) ? toDirectoryView(snap.id, t, null) : null;
}

/** Several listed technicians, in the order asked, for comparison. Unlisted ids are dropped. */
export async function getDirectoryTechnicians(uids: string[], date: string | null = null): Promise<DirectoryTechnicianView[]> {
  if (uids.length === 0) return [];
  const snaps = await db().getAll(...uids.map((uid) => technicians().doc(uid)));
  return snaps
    .filter((s) => s.exists && isListed(s.data() as TechnicianDoc))
    .map((s) => toDirectoryView(s.id, s.data() as TechnicianDoc, date));
}
