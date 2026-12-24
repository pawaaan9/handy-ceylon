import { finishedBookingStatuses, type BookingStatus } from "@/features/bookings/types";

import { MESSAGE_DAYS_AFTER_JOB, type PostingState } from "./types";

/** Everything that decides whether someone may write in a conversation right now. */
export type ThreadFacts = {
  viewer: "customer" | "technician";
  closedByAdmin: boolean;
  blockedByViewer: boolean;
  blockedByOther: boolean;
  /** Approved and not suspended. */
  technicianActive: boolean;
  /** The job these two share, once there is one. */
  booking: { status: BookingStatus; endedAt: number | null } | null;
  /** Before a job: the request still takes answers and this technician's offer or quotation stands. */
  liveResponse: boolean;
};

const DAY_MS = 86_400_000;
const no = (reason: string): PostingState => ({ canPost: false, reason });

export function decidePosting(f: ThreadFacts, now = Date.now()): PostingState {
  if (f.closedByAdmin) return no("Handy Ceylon has stopped messages in this conversation.");
  if (f.blockedByViewer) return no("You've blocked messages between you. Unblock to write again.");
  // Doesn't say who blocked whom.
  if (f.blockedByOther) return no("Messages can't be sent in this conversation right now.");
  if (f.viewer === "technician" && !f.technicianActive) {
    return no("Your technician account isn't active, so you can't send messages.");
  }
  if (f.booking) {
    if (!finishedBookingStatuses.includes(f.booking.status)) return { canPost: true };
    const open = f.booking.endedAt !== null && now - f.booking.endedAt < MESSAGE_DAYS_AFTER_JOB * DAY_MS;
    return open
      ? { canPost: true }
      : no(`This job ended more than ${MESSAGE_DAYS_AFTER_JOB} days ago, so the conversation is closed.`);
  }
  return f.liveResponse ? { canPost: true } : no("This conversation is closed because the offer or request has ended.");
}
