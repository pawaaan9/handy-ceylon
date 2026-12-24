import { readFileSync } from "node:fs";

import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { addDoc, collection, deleteDoc, doc, getDoc, setDoc, updateDoc } from "firebase/firestore";
import { deleteObject, getBytes, listAll, ref, updateMetadata, uploadBytes } from "firebase/storage";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";

/*
 * Phase 7: technician profiles, calendars, notifications and private
 * documents. Every profile write goes through the server, so a technician
 * can never change their verification, and only approved, active
 * technicians covering a request can read it — whatever their token says.
 */
let env: RulesTestEnvironment;
const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46]);

function hostPort(variable: string) {
  const [host, port] = process.env[variable]!.split(":");
  return { host, port: Number(port) };
}

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-handy-ceylon",
    firestore: { rules: readFileSync("firestore.rules", "utf8"), ...hostPort("FIRESTORE_EMULATOR_HOST") },
    storage: { rules: readFileSync("storage.rules", "utf8"), ...hostPort("FIREBASE_STORAGE_EMULATOR_HOST") },
  });
});

afterAll(() => env.cleanup());

const technician = (overrides: Record<string, unknown> = {}) => ({
  accountStatus: "active",
  verificationStatus: "approved",
  categoryIds: ["plumbing"],
  serviceDistricts: ["Kandy"],
  bio: "Plumber",
  availability: "offline",
  ...overrides,
});

beforeEach(async () => {
  await env.clearFirestore();
  await env.clearStorage();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "serviceRequests/r1"), {
      customerId: "alice",
      status: "open",
      selectedTechnicianId: null,
      categoryId: "plumbing",
      district: "Kandy",
      title: "Leaking sink",
    });
    await setDoc(doc(db, "technicians/tom"), technician());
    await setDoc(doc(db, "technicians/gary"), technician({ serviceDistricts: ["Galle"] }));
    await setDoc(doc(db, "technicians/ella"), technician({ categoryIds: ["electrical"] }));
    await setDoc(doc(db, "technicians/sam"), technician({ verificationStatus: "suspended" }));
    await setDoc(doc(db, "technicians/tom/calendar/2030-01-02_morning"), { bookingId: "b1", date: "2030-01-02" });
    await setDoc(doc(db, "technicianApplications/pat"), { uid: "pat", applicationStatus: "pending" });
    await setDoc(doc(db, "notifications/tom/items/n1"), { title: "Offer selected", read: false });
    await uploadBytes(ref(ctx.storage(), "technicianDocuments/tom/1-nvq.pdf"), pdf, { contentType: "application/pdf" });
  });
});

const as = (uid: string, role = "customer", extra: Record<string, unknown> = {}) =>
  env.authenticatedContext(uid, { role, email_verified: true, ...extra });

describe("open requests for technicians", () => {
  it("are readable by an approved technician covering the category and district", async () => {
    await assertSucceeds(getDoc(doc(as("tom", "technician").firestore(), "serviceRequests/r1")));
  });

  it("are hidden from technicians outside the district or category", async () => {
    await assertFails(getDoc(doc(as("gary", "technician").firestore(), "serviceRequests/r1")));
    await assertFails(getDoc(doc(as("ella", "technician").firestore(), "serviceRequests/r1")));
  });

  it("are hidden from a suspended technician, even with a technician token", async () => {
    await assertFails(getDoc(doc(as("sam", "technician").firestore(), "serviceRequests/r1")));
  });

  it("are hidden from pending applicants and from a technician claim without an approved profile", async () => {
    await assertFails(getDoc(doc(as("pat").firestore(), "serviceRequests/r1")));
    await assertFails(getDoc(doc(as("pat", "technician").firestore(), "serviceRequests/r1")));
  });
});

describe("technician profiles", () => {
  it("are readable by their owner only; administrators go through the server", async () => {
    await assertSucceeds(getDoc(doc(as("tom", "technician").firestore(), "technicians/tom")));
    await assertFails(getDoc(doc(as("root", "admin").firestore(), "technicians/tom")));
    await assertFails(getDoc(doc(as("gary", "technician").firestore(), "technicians/tom")));
    await assertFails(getDoc(doc(as("alice").firestore(), "technicians/tom")));
  });

  it("can't be written by the technician — not verification, role data or even the bio", async () => {
    const db = as("tom", "technician").firestore();
    await assertFails(updateDoc(doc(db, "technicians/tom"), { verificationStatus: "approved" }));
    await assertFails(updateDoc(doc(db, "technicians/sam"), { verificationStatus: "approved" }));
    await assertFails(updateDoc(doc(db, "technicians/tom"), { ratingAverage: 5, completedJobs: 99 }));
    await assertFails(updateDoc(doc(db, "technicians/tom"), { bio: "Edited directly" }));
    await assertFails(updateDoc(doc(db, "technicians/tom"), { availability: "online" }));
    await assertFails(setDoc(doc(as("pat").firestore(), "technicians/pat"), technician()));
    await assertFails(deleteDoc(doc(db, "technicians/tom")));
  });

  it("let applicants read but never decide their own application", async () => {
    const db = as("pat").firestore();
    await assertSucceeds(getDoc(doc(db, "technicianApplications/pat")));
    await assertFails(updateDoc(doc(db, "technicianApplications/pat"), { applicationStatus: "approved" }));
  });
});

describe("administrators' browsers", () => {
  it("can't read private records directly, or touch the audit log", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, "customers/alice"), { displayName: "Alice", email: "alice@example.com" });
      await setDoc(doc(db, "customers/alice/addresses/home"), { street: "Temple Road" });
      await setDoc(doc(db, "adminAuditLog/e1"), { actorId: "root", action: "technician_suspended" });
    });
    const root = as("root", "admin").firestore();
    for (const path of ["customers/alice", "customers/alice/addresses/home", "technicianApplications/pat", "adminAuditLog/e1"]) {
      await assertFails(getDoc(doc(root, path)));
    }
    await assertFails(addDoc(collection(root, "adminAuditLog"), { actorId: "sam", action: "refund_issued" }));
    await assertFails(updateDoc(doc(root, "adminAuditLog/e1"), { reason: "Changed later" }));
    await assertFails(deleteDoc(doc(root, "adminAuditLog/e1")));
    await assertFails(setDoc(doc(root, "admins/mallory"), { accountStatus: "active" }));
    await assertFails(setDoc(doc(as("alice").firestore(), "admins/alice"), { accountStatus: "active" }));
    await assertSucceeds(getDoc(doc(as("alice").firestore(), "customers/alice")));
  });
});

describe("profile photos in Storage", () => {
  const png = { contentType: "image/png" };
  it("are public one by one, but can't be listed, replaced or uploaded for someone else", async () => {
    const mine = ref(as("tom", "technician").storage(), "avatars/tom/1-me.png");
    await assertSucceeds(uploadBytes(mine, pdf, png));
    const visitor = env.unauthenticatedContext().storage();
    await assertSucceeds(getBytes(ref(visitor, "avatars/tom/1-me.png")));
    await assertFails(listAll(ref(visitor, "avatars/tom")));
    await assertFails(listAll(ref(visitor, "avatars")));
    await assertFails(uploadBytes(mine, pdf, png));
    await assertFails(deleteObject(mine));
    await assertFails(uploadBytes(ref(as("tina", "technician").storage(), "avatars/tom/2-fake.png"), pdf, png));
    await assertFails(uploadBytes(ref(as("tom", "technician").storage(), "avatars/tom/3.svg"), pdf, { contentType: "image/svg+xml" }));
  });
});

describe("category pictures in Storage", () => {
  it("are public, and saved only by the server", async () => {
    const path = "catalogueImages/plumbing/abc123/1.png";
    await env.withSecurityRulesDisabled(async (ctx) => {
      await uploadBytes(ref(ctx.storage(), path), pdf, { contentType: "image/png" });
    });
    await assertSucceeds(getBytes(ref(env.unauthenticatedContext().storage(), path)));
    for (const person of [as("alice"), as("tom", "technician"), as("root", "admin")]) {
      await assertFails(uploadBytes(ref(person.storage(), "catalogueImages/plumbing/abc123/2.png"), pdf, { contentType: "image/png" }));
    }
  });
});

describe("technician calendars", () => {
  it("are readable by their owner, and written by nobody", async () => {
    await assertSucceeds(getDoc(doc(as("tom", "technician").firestore(), "technicians/tom/calendar/2030-01-02_morning")));
    await assertFails(getDoc(doc(as("root", "admin").firestore(), "technicians/tom/calendar/2030-01-02_morning")));
    await assertFails(getDoc(doc(as("gary", "technician").firestore(), "technicians/tom/calendar/2030-01-02_morning")));
    await assertFails(
      setDoc(doc(as("tom", "technician").firestore(), "technicians/tom/calendar/2030-01-03_morning"), { bookingId: "x" }),
    );
    await assertFails(deleteDoc(doc(as("tom", "technician").firestore(), "technicians/tom/calendar/2030-01-02_morning")));
  });
});

describe("notifications", () => {
  it("are private to their owner and written only by the server", async () => {
    const tom = as("tom", "technician").firestore();
    await assertSucceeds(getDoc(doc(tom, "notifications/tom/items/n1")));
    await assertFails(updateDoc(doc(tom, "notifications/tom/items/n1"), { read: true }));
    await assertFails(updateDoc(doc(tom, "notifications/tom/items/n1"), { title: "Forged" }));
    await assertFails(addDoc(collection(tom, "notifications/tom/items"), { title: "Forged", read: false }));
    await assertFails(getDoc(doc(as("gary", "technician").firestore(), "notifications/tom/items/n1")));
    await assertFails(updateDoc(doc(as("gary", "technician").firestore(), "notifications/tom/items/n1"), { read: true }));
  });
});

describe("private technician documents in Storage", () => {
  it("are readable by the owner only; administrators open them through the app, which records it", async () => {
    await assertSucceeds(getBytes(ref(as("tom", "technician").storage(), "technicianDocuments/tom/1-nvq.pdf")));
    await assertFails(getBytes(ref(as("root", "admin").storage(), "technicianDocuments/tom/1-nvq.pdf")));
    await assertFails(getBytes(ref(as("gary", "technician").storage(), "technicianDocuments/tom/1-nvq.pdf")));
    await assertFails(getBytes(ref(as("alice").storage(), "technicianDocuments/tom/1-nvq.pdf")));
  });

  it("can be uploaded only into the uploader's own folder", async () => {
    await assertSucceeds(
      uploadBytes(ref(as("tom", "technician").storage(), "technicianDocuments/tom/2-licence.pdf"), pdf, {
        contentType: "application/pdf",
      }),
    );
    await assertFails(
      uploadBytes(ref(as("gary", "technician").storage(), "technicianDocuments/tom/3-fake.pdf"), pdf, {
        contentType: "application/pdf",
      }),
    );
    await assertFails(
      uploadBytes(ref(as("tom", "technician").storage(), "technicianDocuments/tom/4-script.html"), pdf, {
        contentType: "text/html",
      }),
    );
    await assertFails(
      uploadBytes(ref(as("tom", "technician", { email_verified: false }).storage(), "technicianDocuments/tom/5-early.pdf"), pdf, {
        contentType: "application/pdf",
      }),
    );
  });

  it("can't be replaced or deleted by their owner once uploaded, so what was reviewed stays", async () => {
    const mine = ref(as("tom", "technician").storage(), "technicianDocuments/tom/1-nvq.pdf");
    await assertFails(uploadBytes(mine, new Uint8Array([1, 2, 3]), { contentType: "application/pdf" }));
    await assertFails(updateMetadata(mine, { contentType: "image/png" }));
    await assertFails(deleteObject(mine));
  });
});
