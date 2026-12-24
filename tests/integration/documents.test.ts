import { beforeEach, describe, expect, it } from "vitest";

import { discardDocument } from "@/features/technicians/server/documents";
import { reviewApplication, submitApplication } from "@/features/technicians/server/applications";
import { addTechnicianDocuments, removeTechnicianDocument } from "@/features/technicians/server/workspace";
import { technicianApplicationSchema } from "@/features/technicians/schemas";
import { ownProfilePhoto, removeProfilePhoto, setProfilePhoto } from "@/features/users/server/profile-photo";
import type { CurrentUser } from "@/features/auth/server/dal";
import { adminAuth, adminDb, adminStorage } from "@/lib/firebase/admin";

import { createCustomer, JPEG, resetEmulators, seedCatalogue, uploadAs } from "./helpers";

const admin = { uid: "root", role: "admin" } as CurrentUser;
const exists = async (path: string) => (await adminStorage().bucket().file(path).exists())[0];
const HTML = Buffer.from("<!doctype html><script>alert(1)</script>");
let uid = "";
let user: CurrentUser;
const mine = (name: string, folder = "technicianDocuments") => `${folder}/${uid}/${name}`;

beforeEach(async () => {
  await resetEmulators();
  await seedCatalogue();
  uid = await createCustomer("pat@example.com", "0771112222");
  await adminAuth().updateUser(uid, { emailVerified: true });
  await adminDb().doc(`customers/${uid}`).update({ photoURL: "https://example.test/pat.jpg" });
  user = { uid, role: "customer" } as CurrentUser;
});

const apply = (qualificationDocumentPaths: string[]) =>
  submitApplication(
    user,
    technicianApplicationSchema.parse({
      fullName: "Pat Fernando",
      phoneNumber: "0771112222",
      professionalIntroduction: "Licensed plumber with ten years fixing leaks and fitting water heaters in Kandy.",
      yearsOfExperience: "10",
      serviceCategoryIds: ["plumbing"],
      skills: "PPR pipes, water heaters",
      qualifications: "NVQ Level 4 Plumbing",
      serviceAreas: ["Kandy"],
      district: "Kandy",
      city: "Kandy",
      qualificationDocumentPaths,
    }),
  );

describe("qualification documents", () => {
  it("must be the applicant's own files and really be what they claim", async () => {
    await uploadAs(mine("1-page.pdf"), "application/pdf", HTML);
    await expect(apply([mine("1-page.pdf")])).rejects.toThrow(/must be a PDF/);
    await uploadAs("technicianDocuments/someone-else/1-nvq.pdf", "application/pdf");
    for (const path of ["technicianDocuments/someone-else/1-nvq.pdf", mine("../someone-else/1-nvq.pdf"), mine("sub/1.pdf"), mine(""), `avatars/${uid}/1.pdf`]) {
      await expect(apply([path])).rejects.toThrow(/can't be used/);
    }
    await expect(apply([mine("9-never-sent.pdf")])).rejects.toThrow(/missing/);
    expect((await adminDb().doc(`technicianApplications/${uid}`).get()).exists).toBe(false);
  });

  it("stay on record once sent; only unsent uploads can be discarded, by their owner", async () => {
    await uploadAs(mine("1-nvq.pdf"), "application/pdf");
    await uploadAs(mine("2-blurry.jpg"), "image/jpeg");
    await apply([mine("1-nvq.pdf")]);

    await discardDocument(uid, mine("2-blurry.jpg"));
    expect(await exists(mine("2-blurry.jpg"))).toBe(false);
    await expect(discardDocument(uid, mine("1-nvq.pdf"))).rejects.toThrow(/on record/);
    await expect(discardDocument("someone-else", mine("1-nvq.pdf"))).rejects.toThrow(/isn't yours/);
    expect(await exists(mine("1-nvq.pdf"))).toBe(true);

    // After approval the reviewed file can't be moved to the profile's list and removed from there.
    await reviewApplication(admin, { applicantUid: uid, decision: "approved" });
    await expect(addTechnicianDocuments(uid, [mine("1-nvq.pdf")])).rejects.toThrow(/already on record/);
    await expect(removeTechnicianDocument(uid, mine("1-nvq.pdf"))).rejects.toThrow(/isn't on your profile/);

    // Later additions are the technician's to take back.
    await uploadAs(mine("3-licence.pdf"), "application/pdf");
    await addTechnicianDocuments(uid, [mine("3-licence.pdf")]);
    await expect(discardDocument(uid, mine("3-licence.pdf"))).rejects.toThrow(/on record/);
    await removeTechnicianDocument(uid, mine("3-licence.pdf"));
    expect([await exists(mine("3-licence.pdf")), await exists(mine("1-nvq.pdf"))]).toEqual([false, true]);
  });
});

describe("profile photos", () => {
  const photo = (name: string) => mine(name, "avatars");

  it("must be the person's own upload and really be a picture", async () => {
    await uploadAs(photo("1-page.jpg"), "image/jpeg", HTML);
    await expect(setProfilePhoto(uid, photo("1-page.jpg"))).rejects.toThrow(/JPG, PNG or WebP/);
    // It would have been public, so it's gone.
    expect(await exists(photo("1-page.jpg"))).toBe(false);
    await uploadAs("avatars/someone-else/1.jpg", "image/jpeg");
    await expect(setProfilePhoto(uid, "avatars/someone-else/1.jpg")).rejects.toThrow(/can't be used/);
    await expect(setProfilePhoto(uid, photo("2-missing.jpg"))).rejects.toThrow(/not found/);
    expect(await exists("avatars/someone-else/1.jpg")).toBe(true);
  });

  it("replace the one before", async () => {
    await uploadAs(photo("1.jpg"), "image/jpeg", JPEG);
    await setProfilePhoto(uid, photo("1.jpg"));
    await uploadAs(photo("2.jpg"), "image/jpeg", JPEG);
    const url = await setProfilePhoto(uid, photo("2.jpg"));
    expect((await adminDb().doc(`customers/${uid}`).get()).data()).toMatchObject({ photoURL: url, photoPath: photo("2.jpg") });
    expect([await exists(photo("1.jpg")), await exists(photo("2.jpg"))]).toEqual([false, true]);
  });

  it("can be removed, which deletes the file everywhere", async () => {
    await uploadAs(photo("1.jpg"), "image/jpeg", JPEG);
    await setProfilePhoto(uid, photo("1.jpg"));
    expect(await ownProfilePhoto(uid)).toMatchObject({ storagePath: photo("1.jpg"), contentType: "image/jpeg" });

    await removeProfilePhoto(uid);
    expect((await adminDb().doc(`customers/${uid}`).get()).data()).toMatchObject({ photoURL: null, photoPath: null });
    expect((await adminAuth().getUser(uid)).photoURL).toBeUndefined();
    expect(await exists(photo("1.jpg"))).toBe(false);
    expect(await ownProfilePhoto(uid)).toBeNull();
    // Nothing left to remove is fine, and a photo is needed again to apply.
    await removeProfilePhoto(uid);
    await uploadAs(mine("1-nvq.pdf"), "application/pdf");
    await expect(apply([mine("1-nvq.pdf")])).rejects.toThrow(/Add a profile photo/);
    await expect(removeProfilePhoto("nobody")).rejects.toThrow(/setting up your account/);
  });

  it("can be changed but not removed from the moment someone applies", async () => {
    const application = async () => (await adminDb().doc(`technicianApplications/${uid}`).get()).data();
    await uploadAs(photo("1.jpg"), "image/jpeg", JPEG);
    await setProfilePhoto(uid, photo("1.jpg"));
    await uploadAs(mine("1-nvq.pdf"), "application/pdf");
    await apply([mine("1-nvq.pdf")]);
    await expect(removeProfilePhoto(uid)).rejects.toThrow(/being checked/);

    // A new photo reaches the administrator too: the old file is gone.
    await uploadAs(photo("2.jpg"), "image/jpeg", JPEG);
    const url = await setProfilePhoto(uid, photo("2.jpg"));
    expect(await application()).toMatchObject({ photoURL: url, applicationStatus: "pending" });

    await reviewApplication(admin, { applicantUid: uid, decision: "approved" });
    await expect(removeProfilePhoto(uid)).rejects.toThrow(/recognise who is coming/);
    expect((await adminDb().doc(`technicians/${uid}`).get()).data()).toMatchObject({ photoURL: url, photoPath: photo("2.jpg") });
    expect(await exists(photo("2.jpg"))).toBe(true);
  });

  it("can be removed again after an application is turned down", async () => {
    await uploadAs(photo("1.jpg"), "image/jpeg", JPEG);
    await setProfilePhoto(uid, photo("1.jpg"));
    await uploadAs(mine("1-nvq.pdf"), "application/pdf");
    await apply([mine("1-nvq.pdf")]);
    await reviewApplication(admin, { applicantUid: uid, decision: "rejected", rejectionReason: "The certificate can't be read." });
    await removeProfilePhoto(uid);
    expect(await exists(photo("1.jpg"))).toBe(false);
    await expect(apply([mine("1-nvq.pdf")])).rejects.toThrow(/Add a profile photo/);
  });
});
