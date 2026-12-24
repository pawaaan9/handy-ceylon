import "server-only";

import { Timestamp } from "firebase-admin/firestore";

import { notifyAdmins, notifyOnce } from "@/features/notifications/server/notify";
import type { BookingDoc } from "@/lib/firestore/models";

import { aboutBooking, customerLinks, refs } from "./shared";

const DAY_MS = 86_400_000;
export const CUSTOMER_REMINDER_DAYS = 2;
export const ADMIN_ALERT_DAYS = 5;

/**
 * Completion requests nobody has answered: reminds the customer once, then
 * tells administrators once. Nothing is ever completed automatically. Run by
 * the same scheduler as email delivery.
 */
export async function remindUnansweredCompletions(now = Date.now()): Promise<number> {
  const waitingFor = async (days: number) =>
    (
      await refs
        .bookings()
        .where("status", "==", "completion_requested")
        .where("updatedAt", "<", Timestamp.fromMillis(now - days * DAY_MS))
        .orderBy("updatedAt", "desc")
        .limit(100)
        .get()
    ).docs.map((d) => ({ id: d.id, booking: d.data() as BookingDoc }));

  const [remind, alert] = await Promise.all([waitingFor(CUSTOMER_REMINDER_DAYS), waitingFor(ADMIN_ALERT_DAYS)]);
  const reminded = await Promise.all(
    remind.map(({ id, booking }) =>
      notifyOnce(booking.customerId, `completion-reminder:${booking.currentCompletionId}`, {
        type: "completion_requested",
        title: "Is your job finished?",
        body: `${booking.summary.title}: your technician is waiting for you to confirm the work or report a problem.`,
        link: customerLinks.booking(id),
        ...aboutBooking(id, booking.requestId),
      }),
    ),
  );
  await Promise.all(
    alert.map(({ id, booking }) =>
      notifyAdmins(`completion-unanswered:${booking.currentCompletionId}`, {
        type: "admin_alert",
        title: `A customer hasn't answered for ${ADMIN_ALERT_DAYS} days`,
        body: `${booking.summary.title}: decide whether the job is finished.`,
        link: `/admin/jobs/${id}`,
        entity: { type: "booking", id },
      }),
    ),
  );
  return reminded.filter(Boolean).length;
}
