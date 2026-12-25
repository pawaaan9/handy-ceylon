import "server-only";

import { createHash } from "node:crypto";

import { FieldValue } from "firebase-admin/firestore";

import {
  isPhoneNumberTaken,
  PHONE_TAKEN_MESSAGE,
  preparePhoneChange,
} from "@/features/users/server/phone-index";
import { defaultLocale, type Locale } from "@/i18n/config";
import { adminAuth, adminDb } from "@/lib/firebase/admin";
import { collections } from "@/lib/firestore/collections";
import { UserFacingError } from "@/lib/errors";
import { countAgainstLimit, rateLimitRef } from "@/lib/rate-limit";

import type { SignUpInput } from "../schemas";
import { setRoleClaim } from "./claims";

type CustomerDetails = {
  fullName: string;
  email: string | null;
  phoneNumber: string;
  /** What the person was reading when they signed up. */
  language: Locale;
};

/**
 * Creates customers/{uid} and the phone index atomically, then sets the
 * `customer` claim. Public registration can only ever produce a customer —
 * there is no input that selects another role.
 */
export async function provisionCustomer(uid: string, details: CustomerDetails): Promise<void> {
  const db = adminDb();
  const customerRef = db.collection(collections.customers).doc(uid);

  await db.runTransaction(async (tx) => {
    // Refuse if this uid already has an account in ANY role collection.
    const existing = await tx.getAll(
      customerRef,
      db.collection(collections.technicians).doc(uid),
      db.collection(collections.admins).doc(uid),
    );
    if (existing.some((s) => s.exists)) throw new UserFacingError("This account is already set up.");
    const applyPhone = await preparePhoneChange(db, tx, uid, null, details.phoneNumber);

    const now = FieldValue.serverTimestamp();
    tx.create(customerRef, {
      uid,
      accountStatus: "active",
      displayName: details.fullName,
      email: details.email,
      phoneNumber: details.phoneNumber,
      photoURL: null,
      photoPath: null,
      language: details.language,
      defaultAddressId: null,
      termsAcceptedAt: now,
      createdAt: now,
      updatedAt: now,
    });
    applyPhone();
  });

  await setRoleClaim(uid, "customer");
}

/** Removes everything provisionCustomer may have written. Used for rollback. */
async function deprovision(uid: string, phoneNumber: string): Promise<void> {
  const db = adminDb();
  await db.runTransaction(async (tx) => {
    const phoneRef = db.collection(collections.phoneIndex).doc(phoneNumber);
    const phone = await tx.get(phoneRef);
    if (phone.exists && phone.get("uid") === uid) tx.delete(phoneRef);
    tx.delete(db.collection(collections.customers).doc(uid));
  });
}

/**
 * Finishes an account created with Google or a mobile number (or one whose
 * sign-up was interrupted). The verified phone number and email come from the
 * Firebase Auth record, so they can't be spoofed through the form.
 */
export async function completeCustomerProfile(
  uid: string,
  input: { fullName: string; phoneNumber?: string; language: Locale },
): Promise<void> {
  const record = await adminAuth().getUser(uid);
  const phoneNumber = record.phoneNumber ?? input.phoneNumber;
  if (!phoneNumber) throw new UserFacingError("Enter your mobile number.", "phoneNumber");
  await provisionCustomer(uid, {
    fullName: input.fullName,
    email: record.email?.toLowerCase() ?? null,
    phoneNumber,
    language: input.language,
  });
  await adminAuth().updateUser(uid, { displayName: input.fullName });
}

/** Generous, because many people can share one mobile network address. */
const signUpLimits = [
  { name: "hour", limit: 20, windowMs: 60 * 60_000 },
  { name: "day", limit: 100, windowMs: 24 * 60 * 60_000 },
];

/**
 * Counts a sign-up attempt from this network address, or refuses it.
 * Accounts are created here on the server, where Firebase's own per-address
 * limits don't apply. Failed attempts count too: each one can tell whether an
 * email or number is registered. Only a hash of the address is kept.
 */
export async function countSignUpAttempt(address: string | null): Promise<void> {
  if (!address) return;
  const ref = rateLimitRef("sign-up", createHash("sha256").update(address).digest("base64url").slice(0, 22));
  await adminDb().runTransaction(async (tx) =>
    countAgainstLimit(tx, await tx.get(ref), signUpLimits, "Too many sign-ups from your network. Try again in an hour, or continue with Google or your mobile number."),
  );
}

/**
 * Public customer sign-up. Order matters for consistency:
 *   1. reject a taken phone number before touching Auth
 *   2. create the Auth user (Firebase enforces unique email)
 *   3. provision Firestore + claims
 * If step 3 fails, steps 2–3 are rolled back so no half-created account remains.
 * Passwords go straight to Firebase Auth and are never stored by us.
 */
export async function createCustomerAccount(input: SignUpInput, language: Locale = defaultLocale): Promise<{ uid: string }> {
  const db = adminDb();
  if (await isPhoneNumberTaken(db, input.phoneNumber)) {
    throw new UserFacingError(PHONE_TAKEN_MESSAGE, "phoneNumber");
  }

  let uid: string;
  try {
    const record = await adminAuth().createUser({
      email: input.email,
      password: input.password,
      displayName: input.fullName,
      emailVerified: false,
      disabled: false,
    });
    uid = record.uid;
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code === "auth/email-already-exists") {
      throw new UserFacingError(
        "An account with this email already exists. Log in or reset your password.",
        "email",
      );
    }
    if (code === "auth/invalid-password") {
      throw new UserFacingError("Choose a stronger password.", "password");
    }
    if (code === "auth/invalid-email") {
      throw new UserFacingError("Enter a valid email address.", "email");
    }
    throw error;
  }

  try {
    await provisionCustomer(uid, { ...input, language });
  } catch (error) {
    await deprovision(uid, input.phoneNumber).catch((e) =>
      console.error("[signup] rollback of Firestore records failed", uid, e),
    );
    await adminAuth()
      .deleteUser(uid)
      .catch((e) => console.error("[signup] rollback of Auth user failed", uid, e));
    throw error;
  }

  return { uid };
}
