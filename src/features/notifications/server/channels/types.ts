import type { EmailImage } from "../../email";
import type { ChannelName } from "../../types";

/** One message, ready for a provider. `id` is stable across retries. */
export type OutboundMessage = {
  id: string;
  /** An email address or a phone number, depending on the channel. */
  to: string;
  subject: string;
  text: string;
  html: string;
  /** Pictures the HTML refers to by cid. Email only. */
  images?: EmailImage[];
};

/** `error` is shown to administrators: no addresses, no credentials. */
export type SendResult =
  | { ok: true; providerMessageId: string | null }
  | { ok: false; retryable: boolean; error: string };

/**
 * A way to send messages outside the app. To add an SMS, WhatsApp or push
 * provider: implement this, list its name in supportedProviders
 * (src/config/messaging.server.ts) and return it from getChannelProvider.
 * `ok: true` may be returned only after the provider has accepted the message.
 */
export type ChannelProvider = {
  channel: ChannelName;
  name: string;
  send(message: OutboundMessage): Promise<SendResult>;
};
