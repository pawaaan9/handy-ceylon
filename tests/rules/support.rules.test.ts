import { readFileSync } from "node:fs";

import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { collection, collectionGroup, deleteDoc, doc, getDoc, getDocs, query, setDoc, updateDoc, where } from "firebase/firestore";
import { deleteObject, getBytes, listAll, ref, uploadBytes } from "firebase/storage";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";

/*
 * Completion evidence, support cases and reviews are only ever read and
 * written by the server. A browser talking to Firebase directly gets nothing,
 * even for its owner, a participant or an administrator: that is what keeps
 * internal notes private and reviews out of technicians' hands.
 */
let env: RulesTestEnvironment;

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

const file = new Uint8Array([1, 2, 3]);
const jpeg = { contentType: "image/jpeg" };
const draft = "evidenceDrafts/tom/0123456789abcdef";
const parties = { customerId: "alice", technicianId: "tom", participantIds: ["alice", "tom"] };
const serverOnly = [
  "bookings/b1/completions/c1",
  "supportCases/s1",
  "supportCases/s1/events/e1",
  "supportCases/s1/internal/n1",
  "reviews/b1",
  "reviews/b1/history/h1",
  "reviewReports/b1_tom",
];
const serverFiles = ["completionMedia/b1/c1/0", "supportMedia/e1/0"];

beforeEach(async () => {
  await env.clearFirestore();
  await env.clearStorage();
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), "bookings/b1"), { ...parties, status: "completion_requested" });
    for (const path of serverOnly) await setDoc(doc(ctx.firestore(), path), { ...parties, rating: 1, status: "published", body: "x" });
    for (const path of [...serverFiles, `${draft}/1-before.jpg`]) await uploadBytes(ref(ctx.storage(), path), file, jpeg);
  });
});

const as = (uid: string, role: string) => env.authenticatedContext(uid, { role });
const people = () => [
  as("alice", "customer"),
  as("bob", "customer"),
  as("tom", "technician"),
  as("tina", "technician"),
  as("root", "admin"),
  env.unauthenticatedContext(),
];

describe("completion records, cases and reviews", () => {
  it("can't be read, written, changed or deleted from any browser", async () => {
    for (const person of people()) {
      const db = person.firestore();
      for (const path of serverOnly) {
        await assertFails(getDoc(doc(db, path)));
        await assertFails(setDoc(doc(db, `${path}-new`), { ...parties, rating: 5 }));
        await assertFails(updateDoc(doc(db, path), { rating: 5 }));
        await assertFails(deleteDoc(doc(db, path)));
      }
    }
  });

  it("can't be listed either, by name or across every case", async () => {
    for (const person of people()) {
      const db = person.firestore();
      await assertFails(getDocs(query(collection(db, "reviews"), where("technicianId", "==", "tom"), where("status", "==", "published"))));
      await assertFails(getDocs(query(collection(db, "supportCases"), where("customerId", "==", "alice"))));
      await assertFails(getDocs(collection(db, "supportCases/s1/internal")));
      await assertFails(getDocs(collectionGroup(db, "internal")));
      await assertFails(getDocs(collectionGroup(db, "completions")));
    }
  });

  it("can't be sidestepped by changing the job or the rating", async () => {
    for (const person of people()) {
      const db = person.firestore();
      await assertFails(updateDoc(doc(db, "bookings/b1"), { status: "completed" }));
      await assertFails(setDoc(doc(db, "technicians/tom"), { ratingAverage: 5, ratingCounts: [0, 0, 0, 0, 99] }, { merge: true }));
    }
  });
});

describe("evidence files", () => {
  it("take photos and PDFs into the sender's own draft folder only", async () => {
    const mine = as("tom", "technician").storage();
    const put = (name: string, contentType: string, bytes = file) => uploadBytes(ref(mine, `${draft}/${name}`), bytes, { contentType });
    await assertSucceeds(put("2-after.webp", "image/webp"));
    await assertSucceeds(put("3-bill.pdf", "application/pdf"));
    await assertFails(put("4-page.html", "text/html"));
    await assertFails(put("5-drawing.svg", "image/svg+xml"));
    await assertFails(put("6-big.jpg", "image/jpeg", new Uint8Array(10 * 1024 * 1024 + 1)));
    await assertFails(put("1-before.jpg", "image/jpeg")); // replacing a file
    await assertFails(uploadBytes(ref(mine, "evidenceDrafts/tom/short/1.jpg"), file, jpeg));
    for (const other of [as("alice", "customer"), as("root", "admin"), env.unauthenticatedContext()]) {
      await assertFails(getBytes(ref(other.storage(), `${draft}/1-before.jpg`)));
      await assertFails(uploadBytes(ref(other.storage(), `${draft}/7-new.jpg`), file, jpeg));
      await assertFails(deleteObject(ref(other.storage(), `${draft}/1-before.jpg`)));
    }
    await assertSucceeds(deleteObject(ref(mine, `${draft}/1-before.jpg`)));
  });

  it("are out of reach once sent, except through the app", async () => {
    for (const person of people()) {
      for (const path of serverFiles) {
        await assertFails(getBytes(ref(person.storage(), path)));
        await assertFails(uploadBytes(ref(person.storage(), `${path}9`), file, jpeg));
        await assertFails(deleteObject(ref(person.storage(), path)));
      }
      await assertFails(listAll(ref(person.storage(), "supportMedia/e1")));
    }
  });
});
