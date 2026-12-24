import { getPaymentConfig } from "@/config/payments.server";
import { applyProviderEvent } from "@/features/payments/server/events";
import { CALLBACK_READY, parseNotification } from "@/features/payments/server/providers/payhere";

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

/** Stops reading at the limit, whatever length the sender declared. Null if there was more. */
async function readUpTo(request: Request, limit: number): Promise<string | null> {
  if (Number(request.headers.get("content-length") ?? 0) > limit) return null;
  const reader = request.body?.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (let part = await reader?.read(); part?.value; part = await reader?.read()) {
    size += part.value.byteLength;
    if (size > limit) {
      await reader?.cancel();
      return null;
    }
    chunks.push(part.value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export async function POST(request: Request) {
  const config = getPaymentConfig();
  if (!config.payhere) return reply(503, "Payments are not configured");
  const body = await readUpTo(request, MAX_BODY_BYTES);
  if (body === null) return reply(413, "Too large");

  const parsed = parseNotification(new URLSearchParams(body), config.payhere);
  // This app asking itself, before a payment, whether one could be recorded here.
  if (!parsed.ok && parsed.isCheck) return reply(200, CALLBACK_READY);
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
