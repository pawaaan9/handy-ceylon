import { vi } from "vitest";

import { POST } from "@/app/api/payments/payhere/notify/route";
import { submitQuotationSchema } from "@/features/bookings/schemas";
import { submitVisitOffer } from "@/features/bookings/server/quotes";
import { decideQuotation, runBookingStep, submitQuotation, type Actor } from "@/features/bookings/server/repository";
import type { RespondCashInput } from "@/features/payments/schemas";
import { respondToCash } from "@/features/payments/server/cash";
import { startCheckout } from "@/features/payments/server/checkout";
import { formatPayHereAmount, notificationSignature } from "@/features/payments/server/providers/payhere";
import { addDays, colomboToday, createServiceRequestSchema } from "@/features/requests/schemas";
import { createServiceRequest } from "@/features/requests/server/repository";
import { adminDb } from "@/lib/firebase/admin";

import { chooseOffer, createCustomerWithAddress, finishJob, seedTechnician } from "./helpers";

export const root = { uid: "root", role: "admin" } as const;
export const VISIT_FEE = 1500;
export const REPAIRS = 26_000;

/** Made-up sandbox credentials: nothing here can reach PayHere. */
export const merchant = { merchantId: "1211149", merchantSecret: "integration-test-secret" };

export function sandbox(overrides: Record<string, string> = {}) {
  const values = {
    PAYMENTS_MODE: "sandbox",
    PAYHERE_MERCHANT_ID: merchant.merchantId,
    PAYHERE_MERCHANT_SECRET: merchant.merchantSecret,
    PAYHERE_APP_ID: "",
    PAYHERE_APP_SECRET: "",
    PAYMENTS_PUBLIC_URL: "https://shop.example",
    PAYMENTS_MAX_ONLINE_LKR: "",
    PLATFORM_COMMISSION_PERCENT: "10",
    PAYMENTS_LIVE_VERIFIED_MERCHANT_ID: "",
    ...overrides,
  };
  for (const [name, value] of Object.entries(values)) vi.stubEnv(name, value);
}

/** Answers calls to PayHere's API; everything else (the emulators) goes through. */
export function stubPayHere(answer: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const real = globalThis.fetch;
  const calls: string[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    if (!new URL(url).hostname.endsWith("payhere.lk")) return real(input, init);
    if (url.endsWith("/oauth/token")) return Response.json({ access_token: "token", expires_in: 599 });
    calls.push(url);
    return answer(url, init);
  });
  return calls;
}

let n = 0;
const key = () => `payment-test-${Date.now()}-${++n}-abcdef`;
export const read = async (path: string) => (await adminDb().doc(path).get()).data()!;
export const account = (bookingId: string) => read(`payments/${bookingId}`);
export const ledger = async (bookingId: string) =>
  (await adminDb().collection(`payments/${bookingId}/ledger`).get()).docs.map((d) => d.data());

/** A visit job with tom: inspected, quoted at 26,000, waiting for the customer. */
export async function inspectedJob() {
  const alice = await createCustomerWithAddress("alice@example.com", "0771234567");
  await seedTechnician("tom");
  const day = (d: number) => addDays(colomboToday(), d);
  const { id: requestId } = await createServiceRequest(
    alice.uid,
    createServiceRequestSchema.parse({
      submissionKey: key(),
      mode: "quote_visit",
      categoryId: "plumbing",
      serviceId: "leak-repair",
      addressId: alice.addressId,
      title: "Dripping bathroom tap",
      description: "Water is leaking steadily from the fitting and the floor around it is wet all day.",
      urgency: "normal",
      timing: "scheduled",
      preferredDate: day(5),
      preferredTimeSlot: "morning",
      accessInstructions: "",
      measurements: "",
      siteConditions: "",
      attachments: [],
    }),
  );
  await submitVisitOffer("tom", {
    requestId,
    inspectionFeeLkr: VISIT_FEE,
    proposedVisits: [{ date: day(2), timeSlot: "morning" }],
    message: null,
  });
  const { bookingId } = await chooseOffer(alice.uid, { requestId, technicianId: "tom", visitIndex: 0 });
  const tom: Actor = { uid: "tom", role: "technician" };
  await runBookingStep(tom, bookingId, "start_travel");
  await runBookingStep(tom, bookingId, "arrive");
  const { id: quotationId } = await submitQuotation(
    "tom",
    submitQuotationSchema.parse({
      bookingId,
      submissionKey: key(),
      inspectionFindings: "The supply pipe behind the wall has corroded and must be replaced.",
      lineItems: [
        { kind: "labour", description: "Replace pipe", quantity: 1, unitPriceLkr: 14_000 },
        { kind: "materials", description: "Pipe and fittings", quantity: 1, unitPriceLkr: 12_000 },
      ],
      estimatedDurationHours: "",
      notes: "",
      revisionReason: "",
    }),
  );
  return { alice: alice.uid, customer: { uid: alice.uid, role: "customer" } as Actor, tom, bookingId, quotationId, requestId };
}

/** The same job with the quotation approved and the work started. */
export async function workingJob() {
  const job = await inspectedJob();
  await decideQuotation(job.alice, { quotationId: job.quotationId, decision: "approve", reason: null });
  await runBookingStep(job.tom, job.bookingId, "start_work");
  return job;
}

export async function completedJob() {
  const job = await workingJob();
  await finishJob(job.alice, "tom", job.bookingId);
  return job;
}

export type Message = { orderId: string; amount: string; currency: string; statusCode: string; paymentId: string };

/** What PayHere would POST, signed with the given secret. */
export function signed(message: Partial<Message> & { orderId: string }, secret = merchant.merchantSecret) {
  const m = { amount: "1500.00", currency: "LKR", statusCode: "2", paymentId: "320000000001", ...message };
  return new URLSearchParams({
    merchant_id: merchant.merchantId,
    order_id: m.orderId,
    payment_id: m.paymentId,
    payhere_amount: m.amount,
    payhere_currency: m.currency,
    status_code: m.statusCode,
    md5sig: notificationSignature({ ...merchant, merchantSecret: secret }, m),
    method: "VISA",
    status_message: "Message",
    card_holder_name: "NIMAL PERERA",
    card_no: "************1292",
    card_expiry: "12/29",
  });
}

export async function deliver(body: URLSearchParams | string): Promise<number> {
  const response = await POST(new Request("https://shop.example/api/payments/payhere/notify", { method: "POST", body: String(body) }));
  return response.status;
}

/** Checkout, then PayHere's signed confirmation. */
export async function payOnline(job: { alice: string; bookingId: string }, amountLkr: number, paymentId = `32${++n}00000`) {
  const { orderId } = await startCheckout(job.alice, { bookingId: job.bookingId, expectedAmountLkr: amountLkr });
  const status = await deliver(signed({ orderId, paymentId, amount: formatPayHereAmount(amountLkr) }));
  if (status !== 200) throw new Error(`callback answered ${status}`);
  return { orderId, paymentId };
}

/** Answers the cash report the job's page is showing. */
export async function answerCash(actor: Actor, input: Omit<RespondCashInput, "reportId">) {
  const reportId = ((await account(input.bookingId)).pendingCash?.id as string | undefined) ?? "none";
  return respondToCash(actor, { ...input, reportId });
}
