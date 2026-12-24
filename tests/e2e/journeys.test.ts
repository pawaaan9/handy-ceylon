import { beforeAll, describe, expect, it } from "vitest";

import { adminDb } from "@/lib/firebase/admin";

import { day, newCast, newRequest, onBooking, payOnline, quote, statusOf, title, type Cast } from "./jobs";
import { key, read, refused, step } from "./people";

/*
 * Each booking method from request to settlement, through the production
 * build. At every step someone uninvolved tries the same thing first.
 */
let cast: Cast;
beforeAll(async () => {
  cast = await newCast();
});

const reviewAndSettle = async (bookingId: string, gross: number) => {
  const { admin, customer, otherCustomer, technician } = cast;
  await step(customer, otherCustomer, `/customer/bookings/${bookingId}`, "submitReviewAction", { bookingId, rating: 5, comment: "Neat, quick work." });
  // Once: a second review is refused, and so is one of your own work.
  refused(await customer.send(`/customer/bookings/${bookingId}`, "submitReviewAction", { bookingId, rating: 1, comment: "Changed my mind" }));
  refused(await technician.send(`/customer/bookings/${bookingId}`, "submitReviewAction", { bookingId, rating: 5, comment: "I was great" }));
  expect(await read(`reviews/${bookingId}`)).toMatchObject({ rating: 5, customerId: customer.uid, technicianId: technician.uid });

  // Handy Ceylon keeps 10%; the technician's share is recorded once, by an administrator.
  const settlement = { bookingId, reference: "BANK-0001", note: "Paid by transfer", expectedPayoutLkr: gross - Math.round(gross / 10) };
  const page = `/admin/payments/${bookingId}`;
  refused(await technician.send(page, "recordSettlementAction", settlement));
  refused(await admin.send(page, "recordSettlementAction", { ...settlement, expectedPayoutLkr: gross }));
  const both = await Promise.all([1, 2].map(() => admin.send(page, "recordSettlementAction", settlement)));
  expect(both.filter((r) => r.ok)).toHaveLength(1);
  expect(await read(`settlements/${bookingId}`)).toMatchObject({ payoutLkr: settlement.expectedPayoutLkr });
  expect(await technician.see("/technician/earnings")).toContain("Earnings");
};

describe("Get Help Now", () => {
  it("goes to one technician, and from inspection to payment", async () => {
    const { customer, technician, otherTechnician, otherCustomer } = cast;
    const requestId = await newRequest(customer, "urgent");
    const page = "/technician/requests";
    expect(await technician.see(page)).toContain(title);

    // Both technicians press Accept at the same moment: one gets it.
    const accept = { requestId, inspectionFeeLkr: 1500, etaMinutes: 30, message: "" };
    const answers = await Promise.all([technician, otherTechnician].map((t) => t.send<{ bookingId: string }>(page, "acceptUrgentRequestAction", accept)));
    expect(answers.filter((a) => a.ok)).toHaveLength(1);
    const winner = answers[0].ok ? technician : otherTechnician;
    const team: Cast = answers[0].ok ? cast : { ...cast, technician: otherTechnician, otherTechnician: technician };
    const { bookingId } = (answers.find((a) => a.ok) as { data: { bookingId: string } }).data;
    expect((await adminDb().collection("bookings").where("requestId", "==", requestId).get()).size).toBe(1);

    const job = onBooking(team, bookingId);
    await job.expectStatus("technician_assigned", "1,500");
    // The technician can't skip the customer's agreement to the visit and its fee.
    refused(await winner.send(job.pages.technician, "bookingStepAction", { bookingId, step: "confirm_visit" }));
    refused(await winner.send(job.pages.technician, "bookingStepAction", { bookingId, step: "start_travel" }));
    await job.byCustomer("bookingStepAction", { step: "confirm_visit" });
    await job.byTechnician("bookingStepAction", { step: "start_travel" });
    await job.byTechnician("bookingStepAction", { step: "arrive" });

    // Quoted, sent back, revised, approved.
    const first = await job.sendQuotation(20_000);
    await job.expectStatus("awaiting_customer_approval", "22,000");
    refused(await winner.send(job.pages.technician, "bookingStepAction", { bookingId, step: "start_work" }));
    await job.byCustomer("decideQuotationAction", { quotationId: first.id, decision: "request_revision", reason: "Please use cheaper fittings." });
    await job.expectStatus("quote_rejected", "Revision requested");
    const second = await job.sendQuotation(16_000);
    // The old price can't be approved from a page left open.
    refused(await customer.send(job.pages.customer, "decideQuotationAction", { quotationId: first.id, decision: "approve", reason: "" }));
    await job.byCustomer("decideQuotationAction", { quotationId: second.id, decision: "approve", reason: "" });
    await job.expectStatus("confirmed", "18,000");
    await job.byTechnician("bookingStepAction", { step: "start_work" });

    const completionId = await job.finishWork();
    refused(await winner.send(job.pages.technician, "confirmCompletionAction", { bookingId, completionId }));
    await job.byCustomer("confirmCompletionAction", { completionId });
    await job.expectStatus("completed", "Completed");

    await payOnline(team, bookingId, 19_500);
    expect(await customer.see(job.pages.customer)).toContain("19,500");
    refused(await customer.send(job.pages.customer, "startCheckoutAction", { bookingId, expectedAmountLkr: 19_500 }));
    // Finished is finished.
    refused(await customer.send(job.pages.customer, "cancelBookingAction", { bookingId, reason: "I'd like my money back" }));

    const before = cast;
    cast = team;
    await reviewAndSettle(bookingId, 19_500);
    cast = before;
    expect((await otherCustomer.open(job.pages.customer)).missing).toBe(true);
  });

  it("can be withdrawn before anyone accepts, and not accepted afterwards", async () => {
    const { customer, otherCustomer, technician } = cast;
    const requestId = await newRequest(customer, "urgent");
    await step(customer, otherCustomer, `/customer/requests/${requestId}`, "cancelServiceRequestAction", { requestId, reason: "other", note: "Fixed it myself" });
    refused(await technician.send(`/technician/requests/${requestId}`, "acceptUrgentRequestAction", { requestId, inspectionFeeLkr: 0, etaMinutes: 30, message: "" }));
    expect(await read(`serviceRequests/${requestId}`)).toMatchObject({ status: "cancelled" });
  });
});

describe("Get a Quote: Technician Visit", () => {
  it("books the chosen visit, moves it, and is paid in cash", async () => {
    const { admin, customer, otherCustomer, technician, otherTechnician } = cast;
    const requestId = await newRequest(customer, "quote_visit");
    const offers = [
      { person: technician, inspectionFeeLkr: 1500, proposedVisits: [{ date: day(2), timeSlot: "morning" }, { date: day(3), timeSlot: "evening" }] },
      { person: otherTechnician, inspectionFeeLkr: 0, proposedVisits: [{ date: day(4), timeSlot: "morning" }] },
    ];
    for (const { person, ...offer } of offers) {
      await person.do(`/technician/requests/${requestId}`, "submitVisitOfferAction", { requestId, message: "", ...offer });
    }
    const page = `/customer/requests/${requestId}`;
    const comparison = await customer.see(page);
    for (const words of ["Tom Fernando", "Tina Dias", "1,500"]) expect(comparison).toContain(words);

    // Choosing twice at once, from two tabs, books one technician.
    const choices = [technician, otherTechnician].map((t, i) => ({ requestId, technicianId: t.uid, visit: offers[i].proposedVisits[0], inspectionFeeLkr: offers[i].inspectionFeeLkr }));
    refused(await customer.send(page, "selectVisitOfferAction", { ...choices[0], inspectionFeeLkr: 0 }));
    refused(await otherCustomer.send(page, "selectVisitOfferAction", choices[0]));
    const { bookingId } = await customer.do<{ bookingId: string }>(page, "selectVisitOfferAction", choices[0]);
    refused(await customer.send(page, "selectVisitOfferAction", choices[1]));
    const job = onBooking(cast, bookingId);
    await job.expectStatus("visit_scheduled", "Visit confirmed");

    // The customer asks for another time; only the technician can agree to it.
    await job.byCustomer("requestRescheduleAction", { to: { date: day(6), timeSlot: "afternoon" }, reason: "We're away that morning." });
    const rescheduleId = (await adminDb().collection(`bookings/${bookingId}/reschedules`).get()).docs[0].id;
    refused(await customer.send(job.pages.customer, "respondRescheduleAction", { bookingId, rescheduleId, decision: "approve", note: "" }));
    await job.byTechnician("respondRescheduleAction", { rescheduleId, decision: "approve", note: "" });
    expect(await read(`bookings/${bookingId}`)).toMatchObject({ scheduledVisit: { date: day(6), timeSlot: "afternoon" } });

    await job.byTechnician("bookingStepAction", { step: "start_travel" });
    await job.byTechnician("bookingStepAction", { step: "arrive" });
    const quoted = await job.sendQuotation(10_000);
    await job.byCustomer("decideQuotationAction", { quotationId: quoted.id, decision: "approve", reason: "" });
    await job.byTechnician("bookingStepAction", { step: "start_work" });

    // Talking about the job, which strangers can't join.
    const { conversationId } = (await read(`bookings/${bookingId}`)) as { conversationId: string };
    await job.byCustomer("sendMessageAction", { conversationId, clientKey: key(), body: "The side gate is open.", attachments: [] });
    expect(await technician.see(job.pages.technician)).toContain("The side gate is open.");

    await job.byCustomer("confirmCompletionAction", { completionId: await job.finishWork() });

    // Cash counts once both agree on the amount.
    await job.byTechnician("reportCashAction", { amountLkr: 13_500 });
    const { pendingCash } = (await read(`payments/${bookingId}`)) as { pendingCash: { id: string } };
    refused(await technician.send(job.pages.technician, "respondCashAction", { bookingId, reportId: pendingCash.id, decision: "confirm" }));
    await job.byCustomer("respondCashAction", { reportId: pendingCash.id, decision: "confirm" });
    expect(await read(`payments/${bookingId}`)).toMatchObject({ cashPaidLkr: 13_500, pendingCash: null });
    expect(await admin.see(`/admin/payments/${bookingId}`)).toContain("13,500");
  });
});

describe("Get a Quote: Quote Online", () => {
  it("compares quotations, and settles a problem before it's finished", async () => {
    const { admin, customer, otherCustomer, technician, otherTechnician } = cast;
    const requestId = await newRequest(customer, "quote_online");
    const page = `/technician/requests/${requestId}`;
    const quotation = (unitPriceLkr: number) => ({
      requestId, submissionKey: key(), lineItems: quote(unitPriceLkr), estimatedDurationHours: "4", exclusions: "Tiling", assumptions: "", notes: "", validForDays: "7",
    });
    refused(await technician.send(page, "submitRemoteQuotationAction", { ...quotation(9000), lineItems: [{ ...quote(9000)[0], unitPriceLkr: -5 }] }));
    const mine = await technician.do<{ id: string }>(page, "submitRemoteQuotationAction", quotation(9000));
    const theirs = await otherTechnician.do<{ id: string }>(page, "submitRemoteQuotationAction", quotation(12_000));
    // Neither technician sees the other's price.
    expect(await technician.see(page)).not.toContain("14,000");
    expect(await otherTechnician.see(page)).not.toContain("11,000");

    const choose = `/customer/requests/${requestId}`;
    const compared = await customer.see(choose);
    for (const words of ["11,000", "14,000"]) expect(compared).toContain(words);
    refused(await otherCustomer.send(choose, "selectRemoteQuotationAction", { quotationId: mine.id }));
    const both = await Promise.all([mine, theirs].map((q) => customer.send<{ bookingId: string }>(choose, "selectRemoteQuotationAction", { quotationId: q.id })));
    expect(both.filter((r) => r.ok)).toHaveLength(1);
    const team: Cast = both[0].ok ? cast : { ...cast, technician: otherTechnician, otherTechnician: technician };
    const total = both[0].ok ? 11_000 : 14_000;
    const { bookingId } = (both.find((r) => r.ok) as { data: { bookingId: string } }).data;
    const job = onBooking(team, bookingId);
    await job.expectStatus("confirmed", total.toLocaleString("en-LK"));
    await job.byTechnician("bookingStepAction", { step: "start_work" });

    // The customer isn't happy; an administrator decides, and nobody else can.
    const completionId = await job.finishWork();
    await job.byCustomer("disputeCompletionAction", { completionId, submissionKey: key(), description: "The joint under the sink still drips when the tap runs.", attachments: [] });
    await job.expectStatus("completion_disputed", "Problem reported");
    refused(await customer.send(job.pages.customer, "startCheckoutAction", { bookingId, expectedAmountLkr: 1 }));
    const decision = { bookingId, outcome: "return_to_work", note: "Please reseal the joint under the sink." };
    for (const person of [customer, team.technician]) refused(await person.send(`/admin/jobs/${bookingId}`, "decideCompletionAction", decision));
    await admin.do(`/admin/jobs/${bookingId}`, "decideCompletionAction", decision);
    expect(await statusOf(bookingId)).toBe("work_in_progress");
    await job.byCustomer("confirmCompletionAction", { completionId: await job.finishWork() });
    await payOnline(team, bookingId, total);

    const before = cast;
    cast = team;
    await reviewAndSettle(bookingId, total);
    cast = before;
  });
});
