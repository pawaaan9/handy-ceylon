import type { BookingMode, BookingStatus } from "./types";

/** How far a job has come and what happens next, in words. Shared by the website and the phone apps. */
type Stage = { label: string; statuses: BookingStatus[] };
export const bookingStages: Record<BookingMode, Stage[]> = {
  urgent: [
    { label: "Technician assigned", statuses: ["technician_assigned"] },
    { label: "Visit confirmed", statuses: ["visit_scheduled"] },
    { label: "On the way", statuses: ["en_route"] },
    { label: "Inspection", statuses: ["inspecting"] },
    { label: "Quotation", statuses: ["awaiting_customer_approval", "quote_rejected"] },
    { label: "Job confirmed", statuses: ["confirmed"] },
    { label: "Work in progress", statuses: ["work_in_progress"] },
    { label: "Customer check", statuses: ["completion_requested", "completion_disputed"] },
    { label: "Completed", statuses: ["completed"] },
  ],
  quote_visit: [
    { label: "Visit booked", statuses: ["visit_scheduled"] },
    { label: "On the way", statuses: ["en_route"] },
    { label: "Inspection", statuses: ["inspecting"] },
    { label: "Final quotation", statuses: ["awaiting_customer_approval", "quote_rejected"] },
    { label: "Job confirmed", statuses: ["confirmed"] },
    { label: "Work in progress", statuses: ["work_in_progress"] },
    { label: "Customer check", statuses: ["completion_requested", "completion_disputed"] },
    { label: "Completed", statuses: ["completed"] },
  ],
  quote_online: [
    { label: "Quotation selected", statuses: ["confirmed"] },
    { label: "On the way", statuses: ["en_route"] },
    { label: "On site", statuses: ["inspecting", "awaiting_customer_approval", "quote_rejected"] },
    { label: "Work in progress", statuses: ["work_in_progress"] },
    { label: "Customer check", statuses: ["completion_requested", "completion_disputed"] },
    { label: "Completed", statuses: ["completed"] },
  ],
};

/** Which step an unfinished or completed job is on, counted from 0. */
export function bookingStage({ mode, status }: { mode: BookingMode; status: BookingStatus }) {
  const list = bookingStages[mode];
  const index = Math.max(0, list.findIndex((p) => p.statuses.includes(status)));
  return { index, count: list.length, label: list[index].label };
}

export type Audience = "customer" | "technician";
const nextSteps: Record<BookingStatus, Record<Audience, string>> = {
  technician_assigned: {
    customer: "Check the inspection fee and arrival time below, then confirm the visit.",
    technician: "Waiting for the customer to confirm the visit and your inspection fee. Don't travel yet.",
  },
  visit_scheduled: {
    customer: "Your technician will come at the agreed time. Keep your phone nearby.",
    technician: "The visit is confirmed. Tap “I'm on my way” when you leave.",
  },
  en_route: {
    customer: "Your technician is on the way.",
    technician: "Tap “I've arrived” when you reach the address.",
  },
  inspecting: {
    customer: "The technician is inspecting. You'll receive an itemized quotation to approve before any repair starts.",
    technician: "Inspect the job, then send your findings with an itemized quotation. Don't start repairs yet.",
  },
  awaiting_customer_approval: {
    customer: "Review the quotation. Paid work starts only after you approve it.",
    technician: "Waiting for the customer to approve your quotation. Don't start paid work until they do.",
  },
  quote_rejected: {
    customer: "You asked for a revision. The technician can send a new quotation, or either of you can cancel.",
    technician: "The customer asked for a revision. Send a revised quotation, or cancel if you can't agree.",
  },
  confirmed: {
    customer: "The job is confirmed at the agreed price. Your technician will start the work.",
    technician: "The customer approved the price. You can start the work.",
  },
  work_in_progress: {
    customer: "Work is under way. Any price change needs your approval before extra work.",
    technician: "When you've finished, ask the customer to confirm below. If the scope changes, send a revised quotation first.",
  },
  completion_requested: {
    customer: "The technician says the work is done. Check it, then confirm it or report a problem below.",
    technician: "Waiting for the customer to check the work and confirm it.",
  },
  completion_disputed: {
    customer: "You reported a problem. The technician can put it right and ask you again; Handy Ceylon can step in.",
    technician: "The customer reported a problem. Put it right, then ask them to check again. Handy Ceylon can step in.",
  },
  completed: {
    customer: "The job is complete. See Payment below for anything left to pay.",
    technician: "Job complete. See Payment below for what the customer still owes.",
  },
  cancelled: { customer: "This job was cancelled.", technician: "This job was cancelled." },
};

/** Quote Online differs before work: the price is already agreed, and the site may change it. */
const onlineSteps: Partial<Record<BookingStatus, Record<Audience, string>>> = {
  confirmed: {
    customer: "You selected this quotation. The technician will arrange the visit with you to do the work.",
    technician: "The customer selected your quotation. Arrange the visit, then tap “I'm on my way”.",
  },
  inspecting: {
    customer: "The technician is checking the site against the quoted scope. Any price change needs your approval.",
    technician:
      "Check the site matches the quoted scope. Start work if it does; if not, send a revised quotation with the reason before doing extra work.",
  },
};

export const nextStepText = (status: BookingStatus, audience: Audience, mode: BookingMode) =>
  (mode === "quote_online" ? onlineSteps[status]?.[audience] : undefined) ?? nextSteps[status][audience];
