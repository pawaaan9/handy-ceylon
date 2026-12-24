import { createHash, timingSafeEqual } from "node:crypto";

import { getMessagingConfig } from "@/config/messaging.server";
import { remindUnansweredCompletions } from "@/features/bookings/server/reminders";
import { deliverDue } from "@/features/notifications/server/deliveries";

/**
 * For a scheduler (every few minutes): reminds customers about unanswered
 * completion requests, then sends waiting messages and retries failed ones.
 * Needs `Authorization: Bearer <CRON_SECRET>`. Hosts such as
 * Vercel call it with GET and add that header themselves.
 */
const reply = (status: number, body: object) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const digest = (value: string) => createHash("sha256").update(value).digest();

async function run(request: Request) {
  const { dispatchSecret } = getMessagingConfig();
  if (!dispatchSecret) return reply(503, { error: "CRON_SECRET isn't set" });
  const given = request.headers.get("authorization") ?? "";
  if (!timingSafeEqual(digest(given), digest(`Bearer ${dispatchSecret}`))) return reply(401, { error: "Unauthorized" });
  try {
    // A problem with reminders mustn't hold up delivery.
    const reminders = await remindUnansweredCompletions().catch((error) => {
      console.error("[bookings] completion reminders failed", error);
      return 0;
    });
    return reply(200, { ...(await deliverDue()), reminders });
  } catch (error) {
    console.error("[notifications] scheduled delivery failed", error);
    return reply(500, { error: "Try again" });
  }
}

export const GET = run;
export const POST = run;
