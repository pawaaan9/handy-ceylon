import { expect } from "vitest";

import type { CheckoutForm } from "@/features/payments/server/providers/types";
import { addDays, colomboToday } from "@/features/requests/schemas";
import type { BookingMode, BookingStatus } from "@/features/bookings/types";
import { adminDb } from "@/lib/firebase/admin";

import { JPEG } from "../integration/helpers";
import { signed } from "../integration/payment-helpers";
import { Visitor } from "./browser";
import { key, newAddress, newAdmin, newCustomer, newTechnician, read, step, type Person } from "./people";
import { merchant } from "./settings";

/** The people in one job, and two who have nothing to do with it. */
export type Cast = {
  admin: Person;
  customer: Person;
  technician: Person & { document: string };
  otherCustomer: Person;
  otherTechnician: Person & { document: string };
};

export async function newCast(): Promise<Cast> {
  const admin = await newAdmin();
  const [customer, otherCustomer, technician, otherTechnician] = await Promise.all([
    newCustomer("Nimal Perera"),
    newCustomer("Bandara Silva"),
    newTechnician("Tom Fernando", admin),
    newTechnician("Tina Dias", admin),
  ]);
  return { admin, customer, technician, otherCustomer, otherTechnician };
}

export const day = (n: number) => addDays(colomboToday(), n);
export const title = "Dripping bathroom tap";

export async function newRequest(customer: Person, mode: BookingMode): Promise<string> {
  const addressId = await newAddress(customer);
  const submissionKey = key();
  const urgent = mode === "urgent";
  const photo = await customer.upload(`requestMedia/${customer.uid}/${submissionKey}/tap.jpg`, "image/jpeg", JPEG);
  const values = {
    submissionKey, mode, categoryId: "plumbing", serviceId: "leak-repair", addressId, title,
    description: "Water is leaking steadily from the fitting and the floor around it is wet all day.",
    urgency: urgent ? "emergency" : "normal", timing: urgent ? "asap" : "scheduled",
    preferredDate: urgent ? "" : day(5), preferredTimeSlot: urgent ? "" : "morning",
    accessInstructions: "", measurements: mode === "quote_online" ? "Half-inch pipe, two metres" : "", siteConditions: "",
    attachments: [{ storagePath: photo, name: "tap.jpg", contentType: "image/jpeg", sizeBytes: JPEG.length }],
  };
  // Pressing the button twice makes one request.
  const [first, second] = await Promise.all([1, 2].map(() => customer.do<{ id: string }>("/customer/requests/new", "createServiceRequestAction", values)));
  expect(second.id).toBe(first.id);
  expect(await customer.see(`/customer/requests/${first.id}`)).toContain(title);
  return first.id;
}

export const statusOf = async (bookingId: string) => (await read(`bookings/${bookingId}`))?.status as BookingStatus;

export const quote = (unitPriceLkr: number) => [
  { kind: "labour", description: "Replace pipe", quantity: 1, unitPriceLkr },
  { kind: "materials", description: "Pipe and fittings", quantity: 2, unitPriceLkr: 1000 },
];

/** Everything that happens on a booking's own page, by the right person after the wrong one was refused. */
export function onBooking({ customer, technician, otherCustomer, otherTechnician }: Cast, bookingId: string) {
  const pages = { customer: `/customer/bookings/${bookingId}`, technician: `/technician/jobs/${bookingId}` };
  const expectStatus = async (status: BookingStatus, words: string) => {
    expect(await statusOf(bookingId)).toBe(status);
    expect(await customer.see(pages.customer)).toContain(words);
    await technician.see(pages.technician);
  };
  return {
    pages,
    expectStatus,
    byCustomer: <T = undefined>(action: string, values: object) => step<T>(customer, otherCustomer, pages.customer, action, { bookingId, ...values }),
    byTechnician: <T = undefined>(action: string, values: object) => step<T>(technician, otherTechnician, pages.technician, action, { bookingId, ...values }),
    sendQuotation: (unitPriceLkr: number, revisionReason = "") =>
      step<{ id: string }>(technician, otherTechnician, pages.technician, "submitQuotationAction", {
        bookingId, submissionKey: key(), lineItems: quote(unitPriceLkr), estimatedDurationHours: "3", notes: "", revisionReason,
        inspectionFindings: "The supply pipe behind the wall has corroded and must be replaced.",
      }),
    /** The technician says it's done; returns the request the customer answers. */
    finishWork: async () => {
      await step(technician, otherTechnician, pages.technician, "requestCompletionAction", {
        bookingId, submissionKey: key(), notes: "Replaced the pipe, resealed the joints and tested for leaks.", photos: [],
      });
      const latest = await adminDb().collection(`bookings/${bookingId}/completions`).orderBy("requestedAt", "desc").limit(1).get();
      return latest.docs[0].id;
    },
  };
}

/** Pays on PayHere's page (played here), whose signed message then arrives several times at once. */
export async function payOnline(cast: Cast, bookingId: string, amountLkr: number): Promise<string> {
  const page = `/customer/bookings/${bookingId}`;
  const { customer, otherCustomer } = cast;
  // A changed amount is refused: the page's figure is only compared, never charged.
  expect(await customer.send(page, "startCheckoutAction", { bookingId, expectedAmountLkr: 1 })).toMatchObject({ ok: false });
  const form = await step<CheckoutForm>(customer, otherCustomer, page, "startCheckoutAction", { bookingId, expectedAmountLkr: amountLkr });
  expect(form).toMatchObject({ url: "https://sandbox.payhere.lk/pay/checkout", fields: { amount: `${amountLkr}.00`, currency: "LKR" } });
  expect(JSON.stringify(form)).not.toContain(merchant.merchantSecret);
  const orderId = form.fields.order_id;

  // Coming back from PayHere proves nothing.
  await customer.see(`/customer/payments/${orderId}`);
  expect((await read(`paymentAttempts/${orderId}`))?.status).not.toBe("successful");

  const message = { orderId, amount: `${amountLkr}.00`, paymentId: `32${Date.now()}` };
  expect(await notify(signed(message, "not-the-secret"))).toBe(400);
  const good = String(signed(message, merchant.merchantSecret));
  expect(await Promise.all([notify(good), notify(good), notify(good)])).toEqual([200, 200, 200]);
  expect((await read(`paymentAttempts/${orderId}`))?.status).toBe("successful");
  const paid = (await adminDb().collection(`payments/${bookingId}/ledger`).get()).docs.filter((d) => d.data().attemptId === orderId);
  expect(paid).toHaveLength(1);
  return orderId;
}

export const notify = async (body: URLSearchParams | string) =>
  (
    await new Visitor().request("/api/payments/payhere/notify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: String(body),
    })
  ).status;
