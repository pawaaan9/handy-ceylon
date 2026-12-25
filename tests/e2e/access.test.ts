import { readdirSync } from "node:fs";

import { beforeAll, describe, expect, it } from "vitest";

import { adminDb } from "@/lib/firebase/admin";
import { collections } from "@/lib/firestore/collections";

import { JPEG } from "../integration/helpers";
import { signed } from "../integration/payment-helpers";
import { baseUrl, failedPartly, Visitor } from "./browser";
import { day, newCast, newRequest, notify, onBooking, payOnline, quote, type Cast } from "./jobs";
import { key, read, refused, type Person } from "./people";
import { cronSecret, merchant } from "./settings";

/*
 * One finished job with everything a job can have, then every page and file
 * in the app, asked for by everyone.
 */
let cast: Cast;
const ids: Record<string, string> = {};
const files: Record<string, string> = {};
/** Things only the two people in the job and administrators may ever receive. */
const SECRET = { chat: "The spare key is under the blue pot.", complaint: "The new tap was already scratched when it was fitted.", note: "Customer has complained twice before." };

const upload = async (person: Person, folder: string, submission: string) => ({
  storagePath: await person.upload(`${folder}/${person.uid}/${submission}/1.jpg`, "image/jpeg", JPEG),
  name: "photo.jpg",
});

beforeAll(async () => {
  cast = await newCast();
  const { admin, customer, technician } = cast;
  ids.requestId = await newRequest(customer, "quote_online");
  const { id: quotationId } = await technician.do<{ id: string }>(`/technician/requests/${ids.requestId}`, "submitRemoteQuotationAction", {
    requestId: ids.requestId, submissionKey: key(), lineItems: quote(9000), estimatedDurationHours: "4", exclusions: "", assumptions: "", notes: "", validForDays: "7",
  });
  const { bookingId } = await customer.do<{ bookingId: string }>(`/customer/requests/${ids.requestId}`, "selectRemoteQuotationAction", { quotationId });
  ids.bookingId = bookingId;
  const job = onBooking(cast, bookingId);
  await job.byTechnician("bookingStepAction", { step: "start_work" });

  const { conversationId } = (await read(`bookings/${bookingId}`)) as { conversationId: string };
  const clientKey = key();
  await job.byCustomer("sendMessageAction", { conversationId, clientKey, body: SECRET.chat, attachments: [await upload(customer, "messageDrafts", clientKey)] });
  const message = (await adminDb().collection(`conversations/${conversationId}/messages`).where("senderId", "==", customer.uid).get()).docs[0].id;
  files.message = `/api/messages/${conversationId}/${message}/0`;
  await job.byTechnician("reportConversationAction", { conversationId, reason: "other", details: "Wants to meet elsewhere" });

  const submissionKey = key();
  await job.byTechnician("requestCompletionAction", {
    submissionKey, notes: "Replaced the pipe and tested for leaks.", photos: [{ ...(await upload(technician, "evidenceDrafts", submissionKey)), kind: "after" }],
  });
  const completionId = (await adminDb().collection(`bookings/${bookingId}/completions`).get()).docs[0].id;
  files.completion = `/api/bookings/${bookingId}/completions/${completionId}/0`;
  await job.byCustomer("confirmCompletionAction", { completionId });
  ids.orderId = await payOnline(cast, bookingId, 11_000);
  await job.byCustomer("submitReviewAction", { rating: 4, comment: "Good work." });

  const caseKey = key();
  await customer.do(`/customer/bookings/${bookingId}`, "openCaseAction", {
    bookingId, category: "work", description: SECRET.complaint, submissionKey: caseKey, attachments: [await upload(customer, "evidenceDrafts", caseKey)],
  });
  const only = async (collection: string) => (await adminDb().collection(collection).where("bookingId", "==", bookingId).get()).docs[0].id;
  ids.caseId = await only("supportCases");
  const opened = (await adminDb().collection(`supportCases/${ids.caseId}/events`).get()).docs.find((d) => d.data().attachments?.length)!;
  files.support = `/api/support/${ids.caseId}/${opened.id}/0`;
  const casePage = `/admin/support/${ids.caseId}`;
  await admin.do(casePage, "takeCaseAction", { caseId: ids.caseId });
  await admin.do(casePage, "addNoteAction", { caseId: ids.caseId, body: SECRET.note, submissionKey: key() });
  ids.reportId = (await adminDb().collection(collections.messageReports).where("conversationId", "==", conversationId).get()).docs[0].id;
  files.document = `/api/admin/technicians/${technician.uid}/documents/${technician.document.split("/").pop()}`;

  Object.assign(ids, { reviewId: bookingId, technicianId: technician.uid, uid: technician.uid, customerUid: customer.uid, categoryId: "plumbing" });
}, 120_000);

const address = (page: string) =>
  page
    .replace(/^\[lang\]\/\(app\)|\/page\.tsx$/g, "")
    .replace("/customers/[uid]", `/customers/${ids.customerUid}`)
    .replace(/\[(\w+)\]/g, (_, name: string) => ids[name] ?? `no-${name}`);
const pages = (readdirSync("src/app", { recursive: true }) as string[]).filter((f) => f.startsWith("[lang]/(app)/") && f.endsWith("/page.tsx"));
const area = (page: string) => page.split("/")[2] as "admin" | "customer" | "technician";
/** For people who want to become technicians, so not kept to technicians. */
const forApplicants = ["[lang]/(app)/technician/register/page.tsx", "[lang]/(app)/technician/application/page.tsx"];
const workspace = pages.filter((p) => !forApplicants.includes(p));

const showsNothingPrivate = (html: string, path: string) => {
  for (const words of [...Object.values(SECRET), "Temple Road", "Dripping bathroom tap", cast.customer.email]) expect(html.includes(words), `${path} shows "${words}"`).toBe(false);
};

describe("every signed-in page", () => {
  it("sends visitors to the login page, and back again afterwards", async () => {
    for (const page of workspace) {
      const path = address(page);
      const seen = await new Visitor().open(path);
      expect(seen.sentTo, path).toBe(`/login?next=${encodeURIComponent(path)}`);
      showsNothingPrivate(seen.html, path);
      // A made-up cookie gets no further.
      const forged = new Visitor();
      forged.cookie = "eyJhbGciOiJub25lIn0.eyJyb2xlIjoiYWRtaW4iLCJzdWIiOiJyb290In0.";
      const tried = await forged.open(path);
      expect(tried.sentTo, path).toMatch(/^\/login/);
      showsNothingPrivate(tried.html, path);
    }
  });

  it("turns away the other two roles", async () => {
    const { admin, customer, technician } = cast;
    for (const person of [admin, customer, technician]) {
      const own = person === admin ? "admin" : person === customer ? "customer" : "technician";
      for (const page of workspace.filter((p) => area(p) !== own)) {
        const seen = await person.open(address(page));
        expect(seen.sentTo, `${own} on ${page}`).toBe(`/${own}/dashboard`);
        // Their own details may be in the menu, but nothing from the other side's page.
        for (const words of person === admin ? Object.values(SECRET) : [SECRET.note]) expect(seen.html.includes(words), page).toBe(false);
      }
    }
  });

  it("arrives whole for the person it belongs to", async () => {
    const simulator = "[lang]/(app)/customer/payments/[orderId]/test/page.tsx";
    for (const page of pages.filter((p) => !forApplicants.includes(p) && p !== simulator)) {
      const person = { admin: cast.admin, customer: cast.customer, technician: cast.technician }[area(page)];
      const seen = await person.open(address(page));
      expect({ page, status: seen.status, sentTo: seen.sentTo, missing: seen.missing, failed: failedPartly(seen.html) }).toEqual({
        // This request is closed now; the technician works from the job's page.
        page, status: 200, sentTo: null, missing: false, failed: false,
      });
      expect(seen.html, page).toContain('<meta name="robots" content="noindex, nofollow"/>');
      if (area(page) !== "admin") expect(seen.html.includes(SECRET.note), `${page} shows an administrator's note`).toBe(false);
    }
    // The payment simulator doesn't exist outside development.
    expect((await cast.customer.open(address(simulator))).missing).toBe(true);
  });

  it("looks the same as a missing page to others with the same role", async () => {
    const shared = ["[lang]/(app)/customer/technicians/[technicianId]/page.tsx"];
    for (const page of pages.filter((p) => p.replace("[lang]", "").includes("[") && area(p) !== "admin" && !shared.includes(p))) {
      const stranger = area(page) === "customer" ? cast.otherCustomer : cast.otherTechnician;
      const seen = await stranger.open(address(page));
      expect(seen.missing, page).toBe(true);
      showsNothingPrivate(seen.html, page);
    }
  });
});

describe("private files", () => {
  const status = async (person: Visitor, path: string) => (await person.request(path)).status;

  it("open for the people in the job and administrators only", async () => {
    const { admin, customer, technician, otherCustomer, otherTechnician } = cast;
    for (const name of ["message", "completion", "support"]) {
      const answers = await Promise.all([new Visitor(), otherCustomer, otherTechnician, customer].map((p) => status(p, files[name])));
      expect({ name, answers }).toEqual({ name, answers: [401, 404, 404, 200] });
    }
    expect(await status(technician, files.completion)).toBe(200);
    expect(await status(technician, files.message)).toBe(200);
    // A complaint is between the customer and Handy Ceylon.
    expect(await status(technician, files.support)).toBe(404);
    // Certificates: administrators, and nobody else through the app.
    const documents = await Promise.all([new Visitor(), customer, otherTechnician, technician, admin].map((p) => status(p, files.document)));
    expect(documents).toEqual([401, 404, 404, 404, 200]);
    // Only files on the person's record, whatever the address says.
    for (const name of ["1-other.pdf", "..%2F..%2Favatars"]) expect(await status(admin, files.document.replace(/[^/]+$/, name))).toBe(404);
  });

  it("include your own profile photo, which only you can open for cropping", async () => {
    const { admin, customer, technician } = cast;
    // Nobody names whose photo it is, so there is no one else's to ask for.
    expect(await Promise.all([new Visitor(), customer, admin, technician].map((p) => status(p, "/api/profile-photo")))).toEqual([401, 404, 404, 200]);
    expect((await technician.request("/api/profile-photo")).headers.get("cache-control")).toBe("no-store");
  });

  it("can't run as a page", async () => {
    const response = await cast.customer.request(files.message);
    expect(Object.fromEntries(response.headers)).toMatchObject({
      "content-type": "image/jpeg", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; sandbox", "cache-control": expect.stringContaining("private"),
    });
    expect((await cast.admin.request(files.document)).headers.get("cache-control")).toBe("no-store");
  });
});

describe("requests from elsewhere", () => {
  it("can't run actions or exports with a visitor's cookie", async () => {
    const page = `/customer/bookings/${ids.bookingId}`;
    await expect(cast.customer.send(page, "signOutAction", undefined, "https://evil.example")).rejects.toThrow(/answered/);
    expect(cast.customer.cookie).not.toBeNull();

    const today = new Date().toISOString().slice(0, 10);
    const ask = (person: Visitor, origin: string) =>
      person.request("/api/admin/reports/transactions", {
        method: "POST", headers: { "Content-Type": "application/json", Origin: origin }, body: JSON.stringify({ from: today, to: today, reason: "Monthly accounts" }),
      });
    expect((await ask(cast.admin, "https://evil.example")).status).toBe(403);
    expect((await ask(new Visitor(), baseUrl)).status).toBe(401);
    for (const person of [cast.customer, cast.technician]) expect((await ask(person, baseUrl)).status).toBe(403);
    const report = await ask(cast.admin, baseUrl);
    expect([report.status, report.headers.get("content-type")]).toEqual([200, "text/csv; charset=utf-8"]);
  });

  it("need the scheduler's secret or PayHere's signature", async () => {
    const deliver = async (authorization?: string) => (await new Visitor().request("/api/notifications/deliver", { headers: authorization ? { authorization } : {} })).status;
    expect([await deliver(), await deliver("Bearer wrong"), await deliver(`Bearer ${cronSecret}`)]).toEqual([401, 401, 200]);
    expect(await notify("order_id=1")).toBe(400);
    expect(await notify("x".repeat(20_000))).toBe(413);

    // Genuine, but for the wrong amount or currency: kept for review, never credited.
    const { orderId } = ids;
    const before = await read(`payments/${ids.bookingId}`);
    for (const change of [{ amount: "1.00" }, { currency: "USD" }]) {
      expect(await notify(signed({ orderId, amount: "11000.00", paymentId: `99${Date.now()}`, ...change }, merchant.merchantSecret))).toBe(200);
    }
    expect(await read(`payments/${ids.bookingId}`)).toEqual(before);
  });
});

describe("sessions", () => {
  it("use a cookie scripts can't read, and only return to this site", async () => {
    const { customer } = cast;
    const old = customer.cookie;
    expect((await customer.open("/login?next=https://evil.example/x")).sentTo).toBe("/customer/dashboard");
    expect((await customer.open("/login?next=//evil.example")).sentTo).toBe("/customer/dashboard");
    expect((await customer.open("/login?next=/admin/dashboard")).sentTo).toBe("/customer/dashboard");
    expect((await customer.open("/login?next=/customer/bookings")).sentTo).toBe("/customer/bookings");
    await customer.do("/customer/dashboard", "signOutAction");
    expect(customer.cookie).toBeNull();
    expect((await customer.open("/customer/dashboard")).sentTo).toMatch(/^\/login/);
    customer.cookie = old;
  });

  it("leave a suspended technician able to read why, but not to work", async () => {
    const { admin, customer, otherTechnician } = cast;
    const requestId = await newRequest(customer, "quote_visit");
    const page = `/technician/requests/${requestId}`;
    const offer = { requestId, inspectionFeeLkr: 500, message: "", proposedVisits: [{ date: day(2), timeSlot: "morning" }] };
    await otherTechnician.do(page, "submitVisitOfferAction", offer);
    await admin.do(`/admin/technicians/${otherTechnician.uid}`, "suspendTechnicianAction", { technicianUid: otherTechnician.uid, reason: "Repeated complaints from customers." });
    expect(await otherTechnician.see("/technician/dashboard")).toContain("Your technician account is suspended");
    refused(await otherTechnician.send("/technician/dashboard", "setAvailabilityAction", { availability: "online" }));
    refused(await otherTechnician.send(page, "submitVisitOfferAction", { ...offer, inspectionFeeLkr: 0 }));
    // An offer made before the suspension can't be booked either.
    refused(await customer.send(`/customer/requests/${requestId}`, "selectVisitOfferAction", { requestId, technicianId: otherTechnician.uid, visit: offer.proposedVisits[0], inspectionFeeLkr: 500 }));
    expect((await customer.open(`/customer/technicians/${otherTechnician.uid}`)).missing).toBe(true);
  });
});
