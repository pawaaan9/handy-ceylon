import { readFileSync } from "node:fs";

import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { collection, collectionGroup, deleteDoc, doc, getDoc, getDocs, setDoc, updateDoc } from "firebase/firestore";
import { ref, uploadBytes } from "firebase/storage";
import { afterAll, beforeAll, describe, it } from "vitest";

import { collections, subcollections } from "@/lib/firestore/collections";

/*
 * Every place the app stores something, taken from the app's own list, so a
 * new collection is covered the day it's added: no browser writes anywhere,
 * and only what's named here can be read, by the people named here.
 */
let env: RulesTestEnvironment;
const hostPort = (variable: string) => {
  const [host, port] = process.env[variable]!.split(":");
  return { host, port: Number(port) };
};

/** Fields that would open a document if a rule trusted the wrong one. */
const contents = {
  uid: "alice", customerId: "alice", technicianId: "tom", selectedTechnicianId: "tom", participantIds: ["alice", "tom"], recipientId: "alice",
  accountStatus: "active", verificationStatus: "approved", status: "pending", active: false, role: "customer",
};
const parents: Record<keyof typeof subcollections, string> = {
  addresses: "customers/alice", offers: "serviceRequests/x", requestPrivate: "serviceRequests/x", requestHistory: "serviceRequests/x",
  statusHistory: "bookings/x", reschedules: "bookings/x", completions: "bookings/x", messages: "conversations/x",
  notificationItems: "notifications/alice", technicianCalendar: "technicians/tom", reviewHistory: "reviews/x",
  supportEvents: "supportCases/x", supportInternal: "supportCases/x", ledger: "payments/x",
};
const owned: string[] = [collections.customers, collections.technicianApplications];
const idOf = (name: string) => (owned.includes(name) ? "alice" : name === collections.technicians ? "tom" : name === collections.admins ? "root" : "x");
const documents = [
  ...Object.values(collections).map((name) => `${name}/${idOf(name)}`),
  ...Object.entries(subcollections).map(([key, name]) => `${parents[key as keyof typeof subcollections]}/${name}/x`),
  "somethingNew/x",
];

const readable: Record<string, string[]> = {
  "customers/alice": ["alice"], "technicianApplications/alice": ["alice"], "technicians/tom": ["tom"], "admins/root": ["root"],
  "serviceRequests/x": ["alice", "tom"], "quotations/x": ["alice", "tom"], "bookings/x": ["alice", "tom"], "conversations/x": ["alice", "tom"], "payments/x": ["alice", "tom"],
  "customers/alice/addresses/x": ["alice"], "notifications/alice/items/x": ["alice"], "technicians/tom/calendar/x": ["tom"],
  "serviceRequests/x/offers/x": ["alice"], "serviceRequests/x/private/x": ["alice", "tom"], "serviceRequests/x/history/x": ["alice", "tom"],
  "bookings/x/statusHistory/x": ["alice", "tom"], "bookings/x/reschedules/x": ["alice", "tom"], "conversations/x/messages/x": ["alice", "tom"],
};

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-handy-ceylon",
    firestore: { rules: readFileSync("firestore.rules", "utf8"), ...hostPort("FIRESTORE_EMULATOR_HOST") },
    storage: { rules: readFileSync("storage.rules", "utf8"), ...hostPort("FIREBASE_STORAGE_EMULATOR_HOST") },
  });
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    for (const path of documents) await setDoc(doc(ctx.firestore(), path), contents);
  });
});
afterAll(() => env.cleanup());

const people = () => ({
  alice: env.authenticatedContext("alice", { role: "customer", email_verified: true }),
  bob: env.authenticatedContext("bob", { role: "customer", email_verified: true }),
  tom: env.authenticatedContext("tom", { role: "technician", email_verified: true }),
  tina: env.authenticatedContext("tina", { role: "technician", email_verified: true }),
  root: env.authenticatedContext("root", { role: "admin", email_verified: true }),
  visitor: env.unauthenticatedContext(),
});

describe.each(["alice", "bob", "tom", "tina", "root", "visitor"] as const)("%s", (name) => {
  it("reads only what's theirs", async () => {
    const db = people()[name].firestore();
    for (const path of documents) {
      const read = getDoc(doc(db, path));
      await (readable[path]?.includes(name) ? assertSucceeds(read) : assertFails(read));
    }
  });

  it("can't write anything, anywhere", async () => {
    const db = people()[name].firestore();
    for (const path of documents) {
      await assertFails(setDoc(doc(db, `${path}-new`), contents));
      await assertFails(updateDoc(doc(db, path), { status: "paid", role: "admin", verificationStatus: "approved", accountStatus: "active" }));
      await assertFails(deleteDoc(doc(db, path)));
    }
  });

  it("can't list whole collections", async () => {
    const db = people()[name].firestore();
    for (const collectionName of Object.values(collections)) await assertFails(getDocs(collection(db, collectionName)));
    for (const group of Object.values(subcollections)) await assertFails(getDocs(collectionGroup(db, group)));
  });

  it("can't put files in the folders the server serves from", async () => {
    const storage = people()[name].storage();
    for (const path of ["serviceRequests/x/media/1.jpg", "conversations/x/m/0", "completionMedia/x/c/0", "supportMedia/e/0", "catalogueImages/c/i/0", "elsewhere/1.jpg", "1.jpg"]) {
      await assertFails(uploadBytes(ref(storage, path), new Uint8Array([0xff, 0xd8, 0xff]), { contentType: "image/jpeg" }));
    }
  });
});
