import { getPaymentConfig } from "@/config/payments.server";
import { applyProviderEvent } from "@/features/payments/server/events";
import { parseNotification } from "@/features/payments/server/providers/payhere";

/**
 * PayHere's server-to-server callback (notify_url). This — not the customer
 * returning to the site — is what confirms a payment. There is no session
 * here: the signature proves who sent it.
 *
 * 200 = understood (including repeats and mismatches kept for review);
 * 400 = not a genuine PayHere message; 5xx = try again.
 */
const MAX_BODY_BYTES = 16 * 1024;
const reply = (status: number, text: string) => new Response(text, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(request: Request) {
  const config = getPaymentConfig();
  if (!config.payhere) return reply(503, "Payments are not configured");
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) return reply(413, "Too large");
  const body = await request.text();
  if (body.length > MAX_BODY_BYTES) return reply(413, "Too large");

  const parsed = parseNotification(new URLSearchParams(body), config.payhere);
  if (!parsed.ok) {
    console.warn("[payments] rejected a callback:", parsed.reason);
    return reply(400, "Invalid notification");
  }
  try {
    const outcome = await applyProviderEvent(parsed.event, {
      provider: "payhere",
      source: "webhook",
      // Late callbacks are still recorded after payments are switched off.
      environment: config.mode === "sandbox" || config.mode === "live" ? config.mode : null,
    });
    if (outcome !== "applied" && outcome !== "repeated") {
      console.warn("[payments] callback needs attention:", parsed.event.orderId, outcome);
    }
    return reply(200, "OK");
  } catch (error) {
    console.error("[payments] callback failed", parsed.event.orderId, error);
    return reply(500, "Try again");
  }
}
