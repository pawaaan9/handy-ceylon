import { randomUUID } from "node:crypto";

import { deleteApp, initializeApp } from "firebase/app";
import { connectAuthEmulator, getAuth, signInWithEmailAndPassword } from "firebase/auth";
import { connectStorageEmulator, getStorage, ref, uploadBytes } from "firebase/storage";
import { expect } from "vitest";

import type { ActionResult } from "@/lib/action-result";
import { adminAuth, adminDb } from "@/lib/firebase/admin";

import { addressInput, JPEG, PROJECT_ID } from "../integration/helpers";
import { createLogin } from "../integration/sessions";
import { failedPartly, Visitor, wordsOn } from "./browser";

/** Someone with an account, using the site the way they would. */
export class Person extends Visitor {
  uid = "";
  constructor(
    readonly name: string,
    readonly email: string,
  ) {
    super();
  }

  /** Opens one of their pages, which must arrive whole. */
  async see(path: string): Promise<string> {
    const page = await this.open(path);
    expect({ path, status: page.status, sentTo: page.sentTo, missing: page.missing, failed: failedPartly(page.html) }).toEqual({
      path, status: 200, sentTo: null, missing: false, failed: false,
    });
    return wordsOn(page.html);
  }

  /** Uploads with the Firebase web SDK, so Storage Rules decide. */
  async upload(path: string, contentType: string, bytes: Uint8Array): Promise<string> {
    const app = initializeApp({ apiKey: "demo-key", projectId: PROJECT_ID, storageBucket: `${PROJECT_ID}.appspot.com` }, randomUUID());
    try {
      const auth = getAuth(app);
      connectAuthEmulator(auth, `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}`, { disableWarnings: true });
      await signInWithEmailAndPassword(auth, this.email, "Valid1Password");
      const storage = getStorage(app);
      const [host, port] = process.env.FIREBASE_STORAGE_EMULATOR_HOST!.split(":");
      connectStorageEmulator(storage, host, Number(port));
      await uploadBytes(ref(storage, path), bytes, { contentType });
      return path;
    } finally {
      await deleteApp(app);
    }
  }
}

let phones = 0;
const phone = () => `077${String(1_000_000 + ++phones + (process.pid % 8000) * 1000).slice(-7)}`;
export const key = () => randomUUID();
export const pdf = Buffer.from("%PDF-1.7\n1 0 obj\n");
export const read = async (path: string) => (await adminDb().doc(path).get()).data();

/** Signs up on the public form, logs in and confirms the email address. */
export async function newCustomer(name: string): Promise<Person> {
  const person = new Person(name, `${name.split(" ")[0].toLowerCase()}-${key().slice(0, 8)}@example.com`);
  await person.do("/signup", "signUpAction", {
    fullName: name,
    email: person.email,
    phoneNumber: phone(),
    password: "Valid1Password",
    confirmPassword: "Valid1Password",
    acceptTerms: true,
    role: "admin", // ignored
  });
  person.uid = (await adminAuth().getUserByEmail(person.email)).uid;
  // The link in the email; Firebase sends it, so it isn't opened here.
  await adminAuth().updateUser(person.uid, { emailVerified: true });
  expect(await person.logIn(person.email)).toBe("/customer/dashboard");
  return person;
}

export async function newAddress(customer: Person): Promise<string> {
  const { recipientName, contactNumber, houseOrBuilding, street, city, district, directions } = addressInput();
  const { id } = await customer.do<{ id: string }>("/customer/addresses/new", "createAddressAction", {
    label: "Home", recipientName, contactNumber, houseOrBuilding, street, city, district, postalCode: "20000", directions: directions ?? "", latitude: "", longitude: "", makeDefault: true,
  });
  return id;
}

/** Administrators are only ever created on the server. */
export async function newAdmin(): Promise<Person> {
  const uid = `admin-${key().slice(0, 8)}`;
  const admin = new Person("Ruwan Admin", await createLogin(uid, "admin"));
  admin.uid = uid;
  expect(await admin.logIn(admin.email)).toBe("/admin/dashboard");
  return admin;
}

/** Applies with a photo and a certificate, and is approved by an administrator. */
export async function newTechnician(name: string, admin: Person): Promise<Person & { document: string }> {
  const person = await newCustomer(name);
  await person.do("/technician/register", "setProfilePhotoAction", await person.upload(`avatars/${person.uid}/1-me.jpg`, "image/jpeg", JPEG));
  const document = await person.upload(`technicianDocuments/${person.uid}/1-nvq.pdf`, "application/pdf", pdf);
  await person.do("/technician/register", "submitTechnicianApplicationAction", {
    fullName: name, phoneNumber: phone(), city: "Kandy", district: "Kandy", serviceAreas: ["Kandy"], serviceCategoryIds: ["plumbing"], yearsOfExperience: "10",
    professionalIntroduction: "Licensed plumber with ten years fixing leaks and fitting water heaters in Kandy.",
    skills: "PPR pipes", qualifications: "NVQ Level 4 Plumbing", qualificationDocumentPaths: [document],
    applicationStatus: "approved", verificationStatus: "approved", // ignored
  });
  // Nothing opens up until someone has decided.
  expect((await person.open("/technician/dashboard")).sentTo).toBe("/technician/application");
  expect(await person.see("/technician/application")).toContain("Pending");

  const page = `/admin/technician-applications/${person.uid}`;
  const decision = { applicantUid: person.uid, decision: "approved", submission: 1, approvalNote: "Called the college about the certificate." };
  expect(await person.send(page, "reviewTechnicianApplicationAction", decision)).toMatchObject({ ok: false });
  await admin.do(page, "reviewTechnicianApplicationAction", decision);
  expect(await person.logIn(person.email)).toBe("/technician/dashboard");
  await person.do("/technician/dashboard", "setAvailabilityAction", { availability: "online" });
  return Object.assign(person, { document });
}

export const refused = (result: ActionResult<unknown>) => expect(result).toMatchObject({ ok: false, error: expect.any(String) });

/**
 * One step of a job. Before the right person takes it, someone else with the
 * same role tries exactly the same thing, and must change nothing.
 */
export async function step<T = undefined>(person: Person, stranger: Person, page: string, action: string, values: unknown): Promise<T> {
  refused(await stranger.send(page, action, values));
  return person.do<T>(page, action, values);
}
