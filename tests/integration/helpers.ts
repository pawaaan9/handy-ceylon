import { addressInputSchema } from "@/features/addresses/schemas";
import { createAddress } from "@/features/addresses/server/repository";
import { signUpSchema } from "@/features/auth/schemas";
import { createCustomerAccount } from "@/features/auth/server/accounts";
import { requestCompletionSchema } from "@/features/bookings/schemas";
import { confirmCompletion, requestCompletion } from "@/features/bookings/server/completion";
import { selectVisitOffer } from "@/features/bookings/server/quotes";
import { adminDb, adminStorage } from "@/lib/firebase/admin";

export const PROJECT_ID = "demo-handy-ceylon";

export async function resetEmulators() {
  const auth = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  const firestore = process.env.FIRESTORE_EMULATOR_HOST;
  await fetch(`http://${auth}/emulator/v1/projects/${PROJECT_ID}/accounts`, { method: "DELETE" });
  await fetch(`http://${firestore}/emulator/v1/projects/${PROJECT_ID}/databases/(default)/documents`, {
    method: "DELETE",
  });
  const [files] = await adminStorage().bucket().getFiles();
  await Promise.all(files.map((f) => f.delete()));
}

export async function createCustomer(email: string, phoneNumber: string) {
  const { uid } = await createCustomerAccount(
    signUpSchema.parse({
      fullName: "Nimal Perera",
      email,
      phoneNumber,
      password: "Valid1Password",
      confirmPassword: "Valid1Password",
      acceptTerms: true,
    }),
  );
  return uid;
}

export const addressInput = (overrides: Record<string, unknown> = {}) =>
  addressInputSchema.parse({
    label: "Home",
    recipientName: "Nimal Perera",
    contactNumber: "0771234567",
    houseOrBuilding: "No. 12",
    street: "Temple Road",
    city: "Kandy",
    district: "Kandy",
    postalCode: "20000",
    directions: "Blue gate",
    latitude: "",
    longitude: "",
    makeDefault: false,
    ...overrides,
  });

export async function createCustomerWithAddress(email: string, phoneNumber: string) {
  const uid = await createCustomer(email, phoneNumber);
  const addressId = await createAddress(uid, addressInput());
  return { uid, addressId };
}

/** Active category with one active service (and optionally an inactive one). */
export async function seedCatalogue() {
  const db = adminDb();
  const now = new Date();
  await db.doc("serviceCategories/plumbing").set({
    slug: "plumbing",
    name: "Plumbing",
    description: "Pipes and taps",
    icon: "wrench",
    imageURL: null,
    keywords: [],
    active: true,
    sortOrder: 0,
    subcategories: [{ id: "leaks", name: "Leaks", sortOrder: 0, active: true }],
    createdAt: now,
    updatedAt: now,
  });
  await db.doc("serviceCategories/electrical").set({
    slug: "electrical",
    name: "Electrical",
    description: "Wiring",
    icon: "zap",
    imageURL: null,
    keywords: [],
    active: true,
    sortOrder: 1,
    subcategories: [],
    createdAt: now,
    updatedAt: now,
  });
  const service = (categoryId: string, subcategoryId: string | null, name: string, active = true) => ({
    categoryId,
    subcategoryId,
    name,
    description: name,
    active,
    sortOrder: 0,
    createdAt: now,
    updatedAt: now,
  });
  await db.doc("services/leak-repair").set(service("plumbing", "leaks", "Leak repair"));
  await db.doc("services/retired-service").set(service("plumbing", null, "Retired", false));
  await db.doc("services/rewiring").set(service("electrical", null, "Rewiring"));
}

/** The first bytes of a real file of each type: uploads are recognised by their contents. */
const samples: Record<string, Buffer> = {
  "image/jpeg": Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1]),
  "application/pdf": Buffer.from("%PDF-1.7\n"),
  "video/mp4": Buffer.from("\0\0\0\x18ftypisom\0\0\x02\0", "latin1"),
};

export const JPEG = samples["image/jpeg"];

export async function uploadAs(path: string, contentType: string, bytes: Buffer | Uint8Array = samples[contentType] ?? Buffer.from("test")) {
  await adminStorage().bucket().file(path).save(Buffer.from(bytes), { contentType, resumable: false });
}

/** An approved technician profile, written directly (no Auth account needed for repository tests). */
export async function seedTechnician(uid: string, overrides: Record<string, unknown> = {}) {
  const now = new Date();
  await adminDb()
    .doc(`technicians/${uid}`)
    .set({
      uid,
      accountStatus: "active",
      displayName: `Tech ${uid}`,
      email: `${uid}@example.com`,
      phoneNumber: "+94770000000",
      photoURL: null,
      photoPath: null,
      bio: "Plumber",
      categoryIds: ["plumbing"],
      serviceDistricts: ["Kandy"],
      skills: ["PPR pipes"],
      yearsOfExperience: 8,
      district: "Kandy",
      city: "Kandy",
      availability: "online",
      verificationStatus: "approved",
      ratingAverage: 0,
      ratingCount: 0,
      completedJobs: 0,
      approvedAt: now,
      approvedBy: "admin",
      createdAt: now,
      updatedAt: now,
      ...overrides,
    });
}

let completions = 0;
/** What a technician sends to say the work is done. */
export const completionInput = (bookingId: string, overrides: Record<string, unknown> = {}) =>
  requestCompletionSchema.parse({
    bookingId,
    submissionKey: `completion-test-${Date.now()}-${++completions}`,
    notes: "Replaced the pipe, resealed the joints and tested for leaks.",
    ...overrides,
  });

/** Finishes work in progress the normal way: the technician asks, the customer confirms. */
export async function finishJob(customerUid: string, technicianUid: string, bookingId: string) {
  const { id: completionId } = await requestCompletion(technicianUid, completionInput(bookingId));
  await confirmCompletion(customerUid, { bookingId, completionId });
}

/** Chooses one of an offer's visit times, sending the time and fee the offer shows, as the page does. */
export async function chooseOffer(customerUid: string, input: { requestId: string; technicianId: string; visitIndex: number }) {
  const { requestId, technicianId, visitIndex } = input;
  const offer = (await adminDb().doc(`serviceRequests/${requestId}/offers/${technicianId}`).get()).data()!;
  return selectVisitOffer(customerUid, { requestId, technicianId, visit: offer.proposedVisits[visitIndex], inspectionFeeLkr: offer.inspectionFeeLkr });
}
