import { beforeEach, describe, expect, it } from "vitest";

import { requestCompletion } from "@/features/bookings/server/completion";
import { listNotifications } from "@/features/notifications/server/notify";
import { MAX_REVIEW_EDITS } from "@/features/reviews/rules";
import { countReportedReviews, getAdminReview, listReviewsPage, moderateReview, reportReview, reportedBy } from "@/features/reviews/server/moderation";
import { editReview, getBookingReview, getRating, listTechnicianReviews, submitReview } from "@/features/reviews/server/repository";
import { writeReviewSchema, type Rating } from "@/features/reviews/types";
import { adminDb } from "@/lib/firebase/admin";

import { completionInput, createCustomer, resetEmulators, seedCatalogue, seedTechnician } from "./helpers";
import { completedJob, inspectedJob, read, root, workingJob } from "./payment-helpers";

beforeEach(async () => {
  await resetEmulators();
  await seedCatalogue();
  await adminDb().doc("admins/root").set({ uid: "root", accountStatus: "active", displayName: "Root", email: "root@example.com" });
});

const DAY = 86_400_000;
const first = { after: null, trail: [] };
const review = (bookingId: string, rating: number, comment = "") => writeReviewSchema.parse({ bookingId, rating, comment });
const daysAgo = (days: number) => new Date(Date.now() - days * DAY);
const rating = async (technicianId = "tom") => {
  const { ratingAverage, ratingCount, ratingCounts } = await read(`technicians/${technicianId}`);
  return { ratingAverage, ratingCount, ratingCounts };
};

/** More finished bookings with tom, each from another customer, copied from a real one. */
async function moreBookings(from: string, count: number) {
  const booking = await read(`bookings/${from}`);
  const ids = Array.from({ length: count }, (_, i) => `extra-booking-${i}`);
  await Promise.all(ids.map((id, i) => adminDb().doc(`bookings/${id}`).set({ ...booking, customerId: `customer-${i}`, participantIds: [`customer-${i}`, "tom"] })));
  return ids.map((id, i) => ({ id, customer: `customer-${i}` }));
}

/** The stored rating must equal a fresh count of the published reviews. */
async function expectRatingMatchesReviews() {
  const published = await adminDb().collection("reviews").where("technicianId", "==", "tom").where("status", "==", "published").get();
  const all = published.docs.map((d) => d.get("rating") as number);
  const stored = await rating();
  expect(stored.ratingCount).toBe(all.length);
  expect(stored.ratingAverage).toBeCloseTo(all.length ? all.reduce((a, b) => a + b, 0) / all.length : 0, 2);
}

describe("who can review", () => {
  it("only the customer, only after completion", async () => {
    const { alice, bookingId } = await inspectedJob();
    const bob = await createCustomer("bob@example.com", "0777654321");
    const every = ["confirmed", "work_in_progress", "completion_requested", "completion_disputed", "cancelled", "quotation_rejected"];
    for (const status of every) {
      await adminDb().doc(`bookings/${bookingId}`).update({ status });
      await expect(submitReview(alice, review(bookingId, 5)), status).rejects.toThrow(/once it's completed/);
    }
    await adminDb().doc(`bookings/${bookingId}`).update({ status: "completed", completedAt: new Date() });
    for (const uid of [bob, "tom", "root"]) await expect(submitReview(uid, review(bookingId, 5)), uid).rejects.toThrow(/could not be found/);
    await expect(submitReview(alice, review("no-such-booking", 5))).rejects.toThrow(/could not be found/);
    expect((await adminDb().collection("reviews").get()).empty).toBe(true);
    expect(await submitReview(alice, review(bookingId, 5))).toEqual({ created: true });
  });

  it("not while the customer is still deciding whether it's done", async () => {
    const { alice, bookingId } = await workingJob();
    await requestCompletion("tom", completionInput(bookingId));
    await expect(submitReview(alice, review(bookingId, 1))).rejects.toThrow(/once it's completed/);
    expect((await getBookingReview(alice, bookingId))?.canReviewUntil).toBeNull();
  });

  it("not once the time is up", async () => {
    const { alice, bookingId } = await completedJob();
    expect((await getBookingReview(alice, bookingId))?.canReviewUntil).not.toBeNull();
    await adminDb().doc(`bookings/${bookingId}`).update({ completedAt: daysAgo(91) });
    await expect(submitReview(alice, review(bookingId, 5))).rejects.toThrow(/90 days/);
    expect((await getBookingReview(alice, bookingId))?.canReviewUntil).toBeNull();
  });
});

describe("one review per booking", () => {
  it("whatever arrives, and however often", async () => {
    const { alice, bookingId } = await completedJob();
    const same = await Promise.all([1, 2, 3].map(() => submitReview(alice, review(bookingId, 4, "Neat work"))));
    expect(same.filter((r) => r.created)).toHaveLength(1);
    await expect(submitReview(alice, review(bookingId, 1, "Changed my mind"))).rejects.toThrow(/already reviewed/);
    const reviews = await adminDb().collection("reviews").get();
    expect(reviews.docs.map((d) => [d.id, d.get("rating"), d.get("comment")])).toEqual([[bookingId, 4, "Neat work"]]);
    expect(reviews.docs[0].get("createdAt").toMillis()).toBeGreaterThan(Date.now() - 60_000); // stamped by the server
    expect(await rating()).toEqual({ ratingAverage: 4, ratingCount: 1, ratingCounts: [0, 0, 0, 1, 0] });
    expect((await listNotifications("tom")).filter((n) => n.type === "review_received")).toHaveLength(1);
  });

  it("counts two different first reviews sent at once only once", async () => {
    const { alice, bookingId } = await completedJob();
    const results = await Promise.allSettled([submitReview(alice, review(bookingId, 5)), submitReview(alice, review(bookingId, 2))]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((await rating()).ratingCount).toBe(1);
    await expectRatingMatchesReviews();
  });
});

describe("changing a review", () => {
  it("is limited, keeps every version and corrects the rating", async () => {
    const { alice, bookingId } = await completedJob();
    await submitReview(alice, review(bookingId, 2, "Left a mess"));
    await editReview(alice, review(bookingId, 2, "Left a mess")); // no change, so it doesn't use one up
    await editReview(alice, review(bookingId, 5, "Came back and cleaned up"));
    expect(await rating()).toEqual({ ratingAverage: 5, ratingCount: 1, ratingCounts: [0, 0, 0, 0, 1] });
    await editReview(alice, review(bookingId, 4, "Came back and cleaned up"));
    await expect(editReview(alice, review(bookingId, 1))).rejects.toThrow(new RegExp(`${MAX_REVIEW_EDITS} times`));
    const { history } = (await getAdminReview(root, bookingId))!;
    expect(history.map((h) => [h.type, h.rating, h.comment])).toEqual([
      ["created", 2, "Left a mess"],
      ["edited", 5, "Came back and cleaned up"],
      ["edited", 4, "Came back and cleaned up"],
    ]);
    expect((await listTechnicianReviews("tom", first)).items[0]).toMatchObject({ rating: 4, edited: true });
  });

  it("stops after the edit period", async () => {
    const { alice, bookingId } = await completedJob();
    await submitReview(alice, review(bookingId, 3));
    await adminDb().doc(`reviews/${bookingId}`).update({ createdAt: daysAgo(15) });
    await expect(editReview(alice, review(bookingId, 5))).rejects.toThrow(/14 days/);
    expect((await getBookingReview(alice, bookingId))?.review).toMatchObject({ editableUntil: null, editsLeft: 0 });
  });

  it("is impossible for the technician, other customers and administrators", async () => {
    const { alice, bookingId } = await completedJob();
    const bob = await createCustomer("bob@example.com", "0777654321");
    await submitReview(alice, review(bookingId, 1, "Never again"));
    for (const uid of ["tom", bob, "root"]) await expect(editReview(uid, review(bookingId, 5)), uid).rejects.toThrow(/could not be found/);
    expect(await getBookingReview("tom", bookingId)).toBeNull();
    expect(await getBookingReview(bob, bookingId)).toBeNull();
    expect(await read(`reviews/${bookingId}`)).toMatchObject({ rating: 1, comment: "Never again", editCount: 0 });
  });
});

describe("ratings on profiles", () => {
  it("come from the reviews, even when many arrive together", async () => {
    const { alice, bookingId } = await completedJob();
    // A made-up average on the profile doesn't survive the first real review.
    await adminDb().doc("technicians/tom").update({ ratingAverage: 5, ratingCount: 400, ratingCounts: [0, 0, 0, 0, 0] });
    await submitReview(alice, review(bookingId, 3));
    expect(await rating()).toMatchObject({ ratingAverage: 3, ratingCount: 1 });
    const extra = await moreBookings(bookingId, 5);
    await Promise.all(extra.map(({ id, customer }, i) => submitReview(customer, review(id, i + 1))));
    expect(await rating()).toEqual({ ratingAverage: 3, ratingCount: 6, ratingCounts: [1, 1, 2, 1, 1] });
    expect(await getRating("tom")).toEqual({ average: 3, count: 6, counts: [1, 1, 2, 1, 1] });
    await expectRatingMatchesReviews();
  });

  it("list reviews in pages, with a first name and nothing that identifies the customer", async () => {
    const { alice, bookingId } = await completedJob();
    await submitReview(alice, review(bookingId, 5, "Quick and tidy"));
    const extra = await moreBookings(bookingId, 4);
    for (const { id, customer } of extra) await submitReview(customer, review(id, 4));
    const pageOne = await listTechnicianReviews("tom", first, 3);
    expect(pageOne.items).toHaveLength(3);
    const pageTwo = await listTechnicianReviews("tom", { after: pageOne.nextAfter!, trail: [] }, 3);
    expect(pageTwo.items).toHaveLength(2);
    expect(pageTwo.nextAfter).toBeNull();
    const mine = pageTwo.items.at(-1)!;
    expect(mine).toMatchObject({ rating: 5, comment: "Quick and tidy", customerFirstName: "Nimal", edited: false });
    expect(JSON.stringify([...pageOne.items, ...pageTwo.items])).not.toMatch(new RegExp(`${alice}|Perera|customer-\\d`));
    // Another technician's page never picks them up, whatever cursor is sent.
    expect((await listTechnicianReviews("tina", { after: pageOne.nextAfter!, trail: [] })).items).toEqual([]);
  });
});

describe("reporting and moderation", () => {
  const report = (reviewId: string) => ({ reviewId, reason: "abusive" as const, details: "It threatens my family" });

  async function reviewedJob(stars: Rating = 1) {
    const job = await completedJob();
    await submitReview(job.alice, review(job.bookingId, stars, "Rude words"));
    return job;
  }

  it("lets a technician flag only their own reviews, once, without changing them", async () => {
    const { alice, bookingId } = await reviewedJob();
    await seedTechnician("tina");
    const bob = await createCustomer("bob@example.com", "0777654321");
    await expect(reportReview({ uid: "tina", role: "technician" }, report(bookingId))).rejects.toThrow(/could not be found/);
    await expect(reportReview({ uid: alice, role: "customer" }, report(bookingId))).rejects.toThrow(/your own review/);
    const tom = { uid: "tom", role: "technician" as const };
    const twice = await Promise.all([reportReview(tom, report(bookingId)), reportReview(tom, report(bookingId))]);
    expect(twice.filter((r) => r.created)).toHaveLength(1);
    await reportReview({ uid: bob, role: "customer" }, report(bookingId));
    expect(await reportedBy("tom", [bookingId])).toEqual(new Set([bookingId]));
    expect(await read(`reviews/${bookingId}`)).toMatchObject({ status: "published", rating: 1, comment: "Rude words", reported: true });
    expect((await rating()).ratingCount).toBe(1); // a report alone changes nothing
    expect(await countReportedReviews(root)).toBe(1);
    expect((await listReviewsPage(root, "reported", first)).items).toMatchObject([{ id: bookingId, technicianName: expect.any(String) }]);
    expect((await listNotifications("root")).filter((n) => n.link === `/admin/reviews/${bookingId}`)).toHaveLength(2);
  });

  it("limits how many reviews one person can report a day", async () => {
    const { bookingId } = await completedJob();
    const extra = await moreBookings(bookingId, 11);
    for (const { id, customer } of extra) await submitReview(customer, review(id, 2));
    const tom = { uid: "tom", role: "technician" as const };
    for (const { id } of extra.slice(0, 10)) await reportReview(tom, report(id));
    await expect(reportReview(tom, report(extra[10].id))).rejects.toThrow(/several reports today/);
  });

  it("takes a review down and puts it back with a reason, and the rating follows", async () => {
    const { alice, bookingId } = await reviewedJob();
    const [other] = await moreBookings(bookingId, 1);
    await submitReview(other.customer, review(other.id, 5));
    await reportReview({ uid: "tom", role: "technician" }, report(bookingId));

    const hide = { reviewId: bookingId, decision: "hide" as const, reason: "Contains threats" };
    await Promise.all([moderateReview(root, hide), moderateReview(root, hide)]);
    expect(await rating()).toEqual({ ratingAverage: 5, ratingCount: 1, ratingCounts: [0, 0, 0, 0, 1] });
    expect((await listTechnicianReviews("tom", first)).items.map((r) => r.id)).toEqual([other.id]);
    expect((await getBookingReview(alice, bookingId))?.review).toMatchObject({ status: "hidden", hiddenReason: "Contains threats", editableUntil: null });
    await expect(editReview(alice, review(bookingId, 5))).rejects.toThrow(/took this review down/);
    await expect(submitReview(alice, review(bookingId, 5))).rejects.toThrow(/already reviewed/); // no second try around it
    await expect(reportReview({ uid: "tom", role: "technician" }, report(bookingId))).rejects.toThrow(/could not be found/);
    expect(await countReportedReviews(root)).toBe(0);

    await moderateReview(root, { reviewId: bookingId, decision: "keep", reason: "On a second look it's fine" });
    expect(await rating()).toMatchObject({ ratingAverage: 3, ratingCount: 2 });
    await expectRatingMatchesReviews();
    const admin = (await getAdminReview(root, bookingId))!;
    expect(admin.history.map((h) => [h.type, h.by, h.rating, h.comment])).toEqual([
      ["created", "customer", 1, "Rude words"],
      ["hidden", "admin", 1, "Rude words"],
      ["restored", "admin", 1, "Rude words"],
    ]);
    expect(admin.reports).toMatchObject([{ status: "resolved", reporterRole: "technician" }]);
  });

  it("answers a report by keeping the review", async () => {
    const { bookingId } = await reviewedJob();
    await reportReview({ uid: "tom", role: "technician" }, report(bookingId));
    await moderateReview(root, { reviewId: bookingId, decision: "keep", reason: "Harsh but honest" });
    expect(await read(`reviews/${bookingId}`)).toMatchObject({ status: "published", reported: false });
    expect((await rating()).ratingCount).toBe(1);
    expect((await listNotifications("tom")).some((n) => n.title === "We've looked at the review you reported")).toBe(true);
  });

  it("is for administrators only", async () => {
    const { bookingId, customer, tom } = await reviewedJob();
    for (const actor of [customer, tom]) {
      await expect(moderateReview(actor, { reviewId: bookingId, decision: "hide", reason: "I don't like it" })).rejects.toThrow(/Only administrators/);
      await expect(getAdminReview(actor, bookingId)).rejects.toThrow(/Only administrators/);
      await expect(listReviewsPage(actor, "reported", first)).rejects.toThrow(/Only administrators/);
      await expect(countReportedReviews(actor)).rejects.toThrow(/Only administrators/);
    }
    expect((await read(`reviews/${bookingId}`)).status).toBe("published");
  });
});
