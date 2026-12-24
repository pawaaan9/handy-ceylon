import "server-only";

import type { Query, QueryDocumentSnapshot, Timestamp } from "firebase-admin/firestore";

import { addressLines } from "@/features/addresses/format";
import { bookingStatuses, finishedBookingStatuses, type BookingStatus, type ServiceRequestStatus } from "@/features/bookings/types";
import type { CaseSummaryView } from "@/features/support/schemas";
import { toCaseSummary } from "@/features/support/server/repository";
import { documentViews, type DocumentView } from "@/features/technicians/server/documents";
import type { TechnicianApplicationStatus } from "@/features/technicians/types";
import { adminDb } from "@/lib/firebase/admin";
import { collections, docIds, subcollections } from "@/lib/firestore/collections";
import type {
  BookingDoc,
  CustomerDoc,
  ServiceRequestDoc,
  ServiceRequestPrivateDoc,
  SupportCaseDoc,
  TechnicianApplicationDoc,
  TechnicianDoc,
} from "@/lib/firestore/models";
import { UserFacingError } from "@/lib/errors";
import { displayNames } from "@/lib/firestore/names";
import { resolveCursor, scanPage } from "@/lib/firestore/paging";
import { formatLocalMobile, maskEmail, maskMobile } from "@/lib/format";
import { PAGE_SIZE, type Page, type PageRequest } from "@/lib/pagination";

import { looksLikeId, matchesSearch, phoneForms } from "../filters";
import { adminLinks } from "../links";
import type { RevealContactInput } from "../schemas";
import { assertAdmin, type AdminActor } from "./actor";
import { recordAuditNow } from "./audit";

/**
 * Customers and technicians, for administrators. Lists and pages carry
 * masked contact details only; the real ones are sent by `revealContact`,
 * which records who asked and why. Searching by a full email address or
 * number still works, because matching happens here on the server.
 */
const db = () => adminDb();
const customers = () => db().collection(collections.customers);
const technicians = () => db().collection(collections.technicians);
const bookings = () => db().collection(collections.bookings);
const iso = (t: unknown) => (t as Timestamp | null | undefined)?.toDate().toISOString() ?? null;
const count = async (query: Query) => (await query.count().get()).data().count;
const SEARCH_SCAN_LIMIT = 1_000;
const RECENT = 10;
const activeStatuses = bookingStatuses.filter((s) => !finishedBookingStatuses.includes(s));

export type PeopleSearch = { q: string | null; rawQ: string | null };
export type MaskedContact = { email: string | null; phoneNumber: string | null };
const masked = (p: { email?: string | null; phoneNumber?: string | null }): MaskedContact => ({
  email: maskEmail(p.email),
  phoneNumber: maskMobile(p.phoneNumber),
});

/** One page of an account collection. A search that is an exact id goes straight to it. */
async function peoplePage<D, T>(params: {
  query: Query;
  collection: FirebaseFirestore.CollectionReference;
  search: PeopleSearch;
  page: PageRequest;
  pageSize: number;
  text: (id: string, data: D) => (string | null | undefined)[];
  row: (id: string, data: D) => T | null;
}): Promise<Page<T>> {
  const { search, page, collection } = params;
  if (!page.after && looksLikeId(search.q, search.rawQ)) {
    const snap = await collection.doc(search.rawQ!).get();
    const found = snap.exists ? params.row(snap.id, snap.data() as D) : null;
    if (found) return { items: [found], nextAfter: null, partial: false };
  }
  return scanPage({
    query: params.query,
    after: await resolveCursor(collection, page.after),
    pageSize: params.pageSize,
    batchSize: search.q ? 100 : undefined,
    maxScan: search.q ? SEARCH_SCAN_LIMIT : undefined,
    keep: (docs: QueryDocumentSnapshot[]) =>
      docs.map((d) => {
        const data = d.data() as D;
        return matchesSearch(params.text(d.id, data), search.q) ? params.row(d.id, data) : null;
      }),
  });
}

// ── Technicians ─────────────────────────────────────────────────────────────

export type AdminTechnicianRow = {
  uid: string;
  displayName: string;
  contact: MaskedContact;
  city: string;
  district: string;
  categoryIds: string[];
  serviceDistricts: string[];
  availability: "online" | "offline";
  active: boolean;
  ratingAverage: number;
  ratingCount: number;
  completedJobs: number;
  approvedAt: string | null;
};

export const technicianFilters = ["all", "online", "offline", "suspended"] as const;
export type TechnicianFilter = (typeof technicianFilters)[number];

const isActiveTechnician = (t: TechnicianDoc) => t.verificationStatus === "approved" && t.accountStatus === "active";

function matchesTechnicianFilter(t: TechnicianDoc, filter: TechnicianFilter): boolean {
  if (filter === "all") return true;
  if (filter === "suspended") return !isActiveTechnician(t);
  return (t.availability ?? "offline") === filter;
}

function toTechnicianRow(uid: string, t: TechnicianDoc): AdminTechnicianRow {
  return {
    uid,
    displayName: t.displayName,
    contact: masked(t),
    city: t.city,
    district: t.district,
    categoryIds: t.categoryIds ?? [],
    serviceDistricts: t.serviceDistricts ?? [],
    availability: t.availability ?? "offline",
    active: isActiveTechnician(t),
    ratingAverage: t.ratingAverage ?? 0,
    ratingCount: t.ratingCount ?? 0,
    completedJobs: t.completedJobs ?? 0,
    approvedAt: iso(t.approvedAt),
  };
}

/** Technicians alphabetically, a page at a time. */
export async function listTechniciansPage(
  actor: AdminActor,
  filters: PeopleSearch & { status: TechnicianFilter },
  page: PageRequest,
  pageSize = PAGE_SIZE,
): Promise<Page<AdminTechnicianRow>> {
  assertAdmin(actor);
  return peoplePage<TechnicianDoc, AdminTechnicianRow>({
    query: technicians().orderBy("displayName"),
    collection: technicians(),
    search: filters,
    page,
    pageSize,
    text: (uid, t) => [uid, t.displayName, t.email, ...phoneForms(t.phoneNumber), t.city, t.district, ...(t.skills ?? [])],
    row: (uid, t) => (matchesTechnicianFilter(t, filters.status) ? toTechnicianRow(uid, t) : null),
  });
}

export async function countTechnicians(actor: AdminActor): Promise<Record<TechnicianFilter, number>> {
  assertAdmin(actor);
  const [all, online, active] = await Promise.all([
    count(technicians()),
    count(technicians().where("availability", "==", "online")),
    count(technicians().where("verificationStatus", "==", "approved").where("accountStatus", "==", "active")),
  ]);
  return { all, online, offline: all - online, suspended: all - active };
}

export type AdminJobSummary = {
  id: string;
  title: string;
  serviceName: string;
  status: BookingStatus;
  otherName: string;
  updatedAt: string | null;
};

/** Recent jobs of one person, with the name of the other person in each. */
async function recentJobs(field: "customerId" | "technicianId", uid: string): Promise<AdminJobSummary[]> {
  const snap = await bookings().where(field, "==", uid).orderBy("updatedAt", "desc").limit(RECENT).get();
  const jobs = snap.docs.map((d) => ({ id: d.id, b: d.data() as BookingDoc }));
  const other = field === "customerId" ? ("technicianId" as const) : ("customerId" as const);
  const names = await displayNames(other === "customerId" ? collections.customers : collections.technicians, jobs.map(({ b }) => b[other]));
  return jobs.map(({ id, b }) => ({
    id,
    title: b.summary.title,
    serviceName: b.summary.serviceName,
    status: b.status,
    otherName: names.get(b[other]) ?? "Unknown",
    updatedAt: iso(b.updatedAt),
  }));
}

async function recentCases(field: "customerId" | "technicianId", uid: string): Promise<CaseSummaryView[]> {
  const snap = await db().collection(collections.supportCases).where(field, "==", uid).orderBy("updatedAt", "desc").limit(RECENT).get();
  return snap.docs.map((d) => toCaseSummary(d.id, d.data() as SupportCaseDoc));
}

export type AdminTechnicianDetail = AdminTechnicianRow & {
  photoURL: string | null;
  verificationStatus: TechnicianDoc["verificationStatus"];
  suspension: { reason: string; at: string | null } | null;
  bio: string;
  yearsOfExperience: number;
  skills: string[];
  qualifications: string | null;
  certifications: NonNullable<TechnicianDoc["certifications"]>;
  approvedByName: string | null;
  /** The application still exists, so its answers can be opened. */
  hasApplication: boolean;
  documents: DocumentView[];
  activeJobs: number;
  jobs: AdminJobSummary[];
  cases: CaseSummaryView[];
};

/** One technician's account, work and documents. The history of decisions comes from the audit log. */
export async function getAdminTechnician(actor: AdminActor, uid: string): Promise<AdminTechnicianDetail | null> {
  assertAdmin(actor);
  const t = (await technicians().doc(uid).get()).data() as TechnicianDoc | undefined;
  if (!t) return null;
  const [applicationSnap, activeJobs, jobs, cases, admins] = await Promise.all([
    db().collection(collections.technicianApplications).doc(uid).get(),
    count(bookings().where("technicianId", "==", uid).where("status", "in", activeStatuses)),
    recentJobs("technicianId", uid),
    recentCases("technicianId", uid),
    displayNames(collections.admins, [t.approvedBy]),
  ]);
  const application = applicationSnap.data() as TechnicianApplicationDoc | undefined;
  return {
    ...toTechnicianRow(uid, t),
    photoURL: t.photoURL,
    verificationStatus: t.verificationStatus,
    suspension: t.suspension ? { reason: t.suspension.reason, at: iso(t.suspension.at) } : null,
    bio: t.bio,
    yearsOfExperience: t.yearsOfExperience,
    skills: t.skills ?? [],
    qualifications: t.qualifications ?? null,
    certifications: t.certifications ?? [],
    approvedByName: admins.get(t.approvedBy) ?? null,
    hasApplication: Boolean(application),
    documents: [
      ...documentViews(uid, application?.qualificationDocumentPaths ?? [], "application"),
      ...documentViews(uid, t.documentPaths ?? [], "profile"),
    ],
    activeJobs,
    jobs,
    cases,
  };
}

// ── Customers ───────────────────────────────────────────────────────────────

export type AdminCustomerRow = {
  uid: string;
  displayName: string;
  contact: MaskedContact;
  active: boolean;
  hasDefaultAddress: boolean;
  createdAt: string | null;
};

export const customerFilters = ["all", "active", "inactive"] as const;
export type CustomerFilter = (typeof customerFilters)[number];

const toCustomerRow = (uid: string, c: CustomerDoc): AdminCustomerRow => ({
  uid,
  displayName: c.displayName,
  contact: masked(c),
  active: c.accountStatus === "active",
  hasDefaultAddress: Boolean(c.defaultAddressId),
  createdAt: iso(c.createdAt),
});

/** Customers, newest sign-ups first, a page at a time. */
export async function listCustomersPage(
  actor: AdminActor,
  filters: PeopleSearch & { status: CustomerFilter },
  page: PageRequest,
  pageSize = PAGE_SIZE,
): Promise<Page<AdminCustomerRow>> {
  assertAdmin(actor);
  return peoplePage<CustomerDoc, AdminCustomerRow>({
    query: customers().orderBy("createdAt", "desc"),
    collection: customers(),
    search: filters,
    page,
    pageSize,
    text: (uid, c) => [uid, c.displayName, c.email, ...phoneForms(c.phoneNumber)],
    row: (uid, c) => {
      const row = toCustomerRow(uid, c);
      return filters.status === "all" || row.active === (filters.status === "active") ? row : null;
    },
  });
}

export async function countCustomers(actor: AdminActor): Promise<Record<CustomerFilter, number>> {
  assertAdmin(actor);
  const [all, active] = await Promise.all([count(customers()), count(customers().where("accountStatus", "==", "active"))]);
  return { all, active, inactive: all - active };
}

export type AdminCustomerDetail = AdminCustomerRow & {
  isTechnician: boolean;
  applicationStatus: TechnicianApplicationStatus | null;
  /** How many addresses are saved. Where they are isn't needed here. */
  savedAddresses: number;
  requestCount: number;
  jobCount: number;
  activeJobs: number;
  completedJobs: number;
  requests: { id: string; title: string; serviceName: string; status: ServiceRequestStatus; createdAt: string | null }[];
  jobs: AdminJobSummary[];
  cases: CaseSummaryView[];
};

export async function getAdminCustomer(actor: AdminActor, uid: string): Promise<AdminCustomerDetail | null> {
  assertAdmin(actor);
  const c = (await customers().doc(uid).get()).data() as CustomerDoc | undefined;
  if (!c) return null;
  const requests = db().collection(collections.serviceRequests).where("customerId", "==", uid);
  const jobs = bookings().where("customerId", "==", uid);
  const [technician, application, savedAddresses, requestCount, recent, jobCount, activeJobs, completedJobs, latestJobs, cases] = await Promise.all([
    technicians().doc(uid).get(),
    db().collection(collections.technicianApplications).doc(uid).get(),
    count(customers().doc(uid).collection(subcollections.addresses)),
    count(requests),
    requests.orderBy("createdAt", "desc").limit(RECENT).get(),
    count(jobs),
    count(jobs.where("status", "in", activeStatuses)),
    count(jobs.where("status", "==", "completed")),
    recentJobs("customerId", uid),
    recentCases("customerId", uid),
  ]);
  return {
    ...toCustomerRow(uid, c),
    isTechnician: technician.exists,
    applicationStatus: (application.get("applicationStatus") as TechnicianApplicationStatus | undefined) ?? null,
    savedAddresses,
    requestCount,
    jobCount,
    activeJobs,
    completedJobs,
    requests: recent.docs.map((d) => {
      const r = d.data() as ServiceRequestDoc;
      return { id: d.id, title: r.title, serviceName: r.catalogue.serviceName, status: r.status, createdAt: iso(r.createdAt) };
    }),
    jobs: latestJobs,
    cases,
  };
}

// ── Contact details ─────────────────────────────────────────────────────────

export type RevealedContact = {
  email: string | null;
  phoneNumber: string | null;
  /** Only for a request: where the job is, and how to get in. */
  address: string[] | null;
  accessInstructions: string | null;
};

/** The real contact details of one person, or of one request with its address. Recorded before they are sent. */
export async function revealContact(actor: AdminActor, { type, id, reason }: RevealContactInput): Promise<RevealedContact> {
  assertAdmin(actor);
  if (type === "request") {
    const ref = db().collection(collections.serviceRequests).doc(id);
    const [requestSnap, privateSnap] = await db().getAll(ref, ref.collection(subcollections.requestPrivate).doc(docIds.requestPrivateDetails));
    const request = requestSnap.data() as ServiceRequestDoc | undefined;
    if (!request) throw new UserFacingError("This record could not be found.");
    const details = privateSnap.data() as ServiceRequestPrivateDoc | undefined;
    const customer = (await customers().doc(request.customerId).get()).data() as CustomerDoc | undefined;
    await recordAuditNow(actor, { action: "contact_viewed", target: { type, id, label: request.title, link: adminLinks.request(id) }, reason });
    return {
      email: customer?.email ?? null,
      phoneNumber: formatLocalMobile(customer?.phoneNumber) || null,
      address: details
        ? [...addressLines(details.address), `Contact: ${details.address.recipientName}, ${formatLocalMobile(details.address.contactNumber)}`]
        : null,
      accessInstructions: details?.accessInstructions ?? null,
    };
  }
  const collection = { customer: collections.customers, technician: collections.technicians, application: collections.technicianApplications }[type];
  const person = (await db().collection(collection).doc(id).get()).data() as Pick<CustomerDoc, "displayName" | "email" | "phoneNumber"> | undefined;
  if (!person) throw new UserFacingError("This record could not be found.");
  await recordAuditNow(actor, { action: "contact_viewed", target: { type, id, label: person.displayName, link: adminLinks[type](id) }, reason });
  return { email: person.email, phoneNumber: formatLocalMobile(person.phoneNumber) || null, address: null, accessInstructions: null };
}
