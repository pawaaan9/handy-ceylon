import { readFileSync } from "node:fs";

import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from "firebase/firestore";
import { deleteObject, getBytes, ref, uploadBytes } from "firebase/storage";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";

/*
 * Browsers may only read (and watch) their own notifications and
 * conversations. Every write goes through the server, so nobody can skip a
 * block, a limit or a file check by talking to Firebase directly.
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
const draft = "messageDrafts/alice/0123456789abcdef";

beforeEach(async () => {
  await env.clearFirestore();
  await env.clearStorage();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "notifications/alice/items/n1"), { recipientId: "alice", title: "New quotation", read: false, createdAt: new Date() });
    await setDoc(doc(db, "conversations/r1_tom"), { participantIds: ["alice", "tom"], customerId: "alice", technicianId: "tom" });
    await setDoc(doc(db, "conversations/r1_tom/messages/m1"), { senderId: "alice", body: "Hi", attachments: [], createdAt: new Date() });
    for (const path of ["notificationDeliveries/d1", "messageReports/p1", "messageBlocks/alice_tom", "conversationAccessLog/a1", "rateLimits/messages_alice"]) {
      await setDoc(doc(db, path), { recipientId: "alice", reporterId: "alice", blockerId: "alice" });
    }
    await uploadBytes(ref(ctx.storage(), "conversations/r1_tom/m1/0"), file, { contentType: "image/jpeg" });
    await uploadBytes(ref(ctx.storage(), `${draft}/1-photo.jpg`), file, { contentType: "image/jpeg" });
  });
});

const as = (uid: string, role = "customer") => env.authenticatedContext(uid, { role });
const people = () => ({
  alice: as("alice"),
  tom: as("tom", "technician"),
  bob: as("bob"),
  tina: as("tina", "technician"),
  root: as("root", "admin"),
  visitor: env.unauthenticatedContext(),
});

describe("notifications", () => {
  it("can be watched by their recipient alone", async () => {
    for (const [name, person] of Object.entries(people())) {
      const unread = query(
        collection(person.firestore(), "notifications/alice/items"),
        where("read", "==", false),
        orderBy("createdAt", "desc"),
        limit(100),
      );
      await (name === "alice" ? assertSucceeds(getDocs(unread)) : assertFails(getDocs(unread)));
    }
  });

  it("can't be written from a browser, even by their recipient or an administrator", async () => {
    for (const person of [as("alice"), as("root", "admin")]) {
      const db = person.firestore();
      await assertFails(updateDoc(doc(db, "notifications/alice/items/n1"), { read: true }));
      await assertFails(addDoc(collection(db, "notifications/alice/items"), { title: "Forged", read: false }));
      await assertFails(deleteDoc(doc(db, "notifications/alice/items/n1")));
    }
  });
});

describe("conversations", () => {
  it("can be watched only by the two people in them — not by administrators", async () => {
    for (const [name, person] of Object.entries(people())) {
      const db = person.firestore();
      const inIt = name === "alice" || name === "tom";
      const check = inIt ? assertSucceeds : assertFails;
      await check(getDoc(doc(db, "conversations/r1_tom")));
      await check(getDocs(query(collection(db, "conversations/r1_tom/messages"), orderBy("createdAt", "desc"), limit(50))));
    }
  });

  it("don't accept messages straight from a browser", async () => {
    for (const [uid, role] of [["alice", "customer"], ["tom", "technician"]] as const) {
      const db = as(uid, role).firestore();
      await assertFails(
        addDoc(collection(db, "conversations/r1_tom/messages"), { senderId: uid, body: "Hi", attachments: [], createdAt: serverTimestamp() }),
      );
      await assertFails(updateDoc(doc(db, "conversations/r1_tom/messages/m1"), { body: "Changed" }));
      await assertFails(deleteDoc(doc(db, "conversations/r1_tom/messages/m1")));
      await assertFails(updateDoc(doc(db, "conversations/r1_tom"), { closedByAdmin: false }));
    }
  });

  it("keep reports, blocks, limits, access records and deliveries on the server", async () => {
    for (const path of ["notificationDeliveries/d1", "messageReports/p1", "messageBlocks/alice_tom", "conversationAccessLog/a1", "rateLimits/messages_alice"]) {
      for (const person of Object.values(people())) {
        await assertFails(getDoc(doc(person.firestore(), path)));
        await assertFails(setDoc(doc(person.firestore(), path), { count: 0 }));
        await assertFails(deleteDoc(doc(person.firestore(), path)));
      }
    }
  });
});

describe("message files", () => {
  it("take approved types into the sender's own draft folder only", async () => {
    const mine = as("alice").storage();
    const put = (name: string, contentType: string, bytes = file) => uploadBytes(ref(mine, `${draft}/${name}`), bytes, { contentType });
    await assertSucceeds(put("2-photo.png", "image/png"));
    await assertSucceeds(put("3-quote.pdf", "application/pdf"));
    await assertFails(put("4-page.html", "text/html"));
    await assertFails(put("5-drawing.svg", "image/svg+xml"));
    await assertFails(put("6-clip.mp4", "video/mp4"));
    await assertFails(put("7-big.jpg", "image/jpeg", new Uint8Array(10 * 1024 * 1024 + 1)));
    await assertFails(put("1-photo.jpg", "image/jpeg")); // replacing a file
    await assertFails(uploadBytes(ref(as("tom", "technician").storage(), `${draft}/8-photo.jpg`), file, { contentType: "image/jpeg" }));
    await assertFails(getBytes(ref(as("tom", "technician").storage(), `${draft}/1-photo.jpg`)));
    await assertSucceeds(deleteObject(ref(mine, `${draft}/1-photo.jpg`)));
  });

  it("are out of reach once sent, except through the app", async () => {
    for (const person of Object.values(people())) {
      await assertFails(getBytes(ref(person.storage(), "conversations/r1_tom/m1/0")));
      await assertFails(uploadBytes(ref(person.storage(), "conversations/r1_tom/m1/1"), file, { contentType: "image/jpeg" }));
      await assertFails(deleteObject(ref(person.storage(), "conversations/r1_tom/m1/0")));
    }
  });
});
