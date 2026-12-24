import "server-only";

import nodemailer from "nodemailer";

import type { SmtpSettings } from "@/config/messaging.server";

import type { ChannelProvider, SendResult } from "./types";

type SmtpError = { code?: string; responseCode?: number };

/**
 * Turns an SMTP failure into a fixed sentence. The server's own reply isn't
 * kept because it often repeats the recipient's address.
 */
export function describeSmtpError(error: unknown): Extract<SendResult, { ok: false }> {
  const { code, responseCode } = (error ?? {}) as SmtpError;
  const reply = responseCode ? ` (SMTP ${responseCode})` : "";
  if (code === "EAUTH") {
    // Retried: nothing was sent, and it works again once the settings are fixed.
    return { ok: false, retryable: true, error: `The email server refused the login${reply}. Check SMTP_USER and SMTP_PASSWORD.` };
  }
  if (responseCode && responseCode >= 500) {
    return { ok: false, retryable: false, error: `The email server refused this message${reply}.` };
  }
  if (responseCode && responseCode >= 400) {
    return { ok: false, retryable: true, error: `The email server asked us to try again later${reply}.` };
  }
  if (code === "EENVELOPE" || code === "EMESSAGE") {
    return { ok: false, retryable: false, error: "The email server couldn't accept this address or message." };
  }
  if (code === "ETLS") {
    return { ok: false, retryable: true, error: "A secure connection to the email server couldn't be made. Check SMTP_HOST and SMTP_PORT." };
  }
  return { ok: false, retryable: true, error: "The email server couldn't be reached. Check SMTP_HOST and SMTP_PORT." };
}

/** Email through any provider's SMTP server. Resolves ok only once that server has accepted the message. */
export function smtpProvider(settings: SmtpSettings): ChannelProvider {
  return {
    channel: "email",
    name: "smtp",
    async send(message) {
      const transport = nodemailer.createTransport({
        host: settings.host,
        port: settings.port,
        secure: settings.secure,
        requireTLS: settings.requireTls && !settings.secure,
        ignoreTLS: !settings.requireTls,
        auth: settings.auth ?? undefined,
        // Well inside the delivery lease, so one message is never sent by two workers.
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 20_000,
        disableFileAccess: true,
        disableUrlAccess: true,
      });
      try {
        const domain = settings.from.replace(/>$/, "").split("@").pop()!;
        const info = await transport.sendMail({
          from: settings.from,
          to: { name: "", address: message.to },
          subject: message.subject,
          text: message.text,
          html: message.html,
          attachments: message.images?.map((image) => ({
            cid: image.cid,
            filename: image.filename,
            content: Buffer.from(image.base64, "base64"),
            contentType: "image/png",
            contentDisposition: "inline" as const,
          })),
          // The same on every retry, so mail programs can drop a repeat.
          messageId: `<${message.id}@${domain}>`,
          headers: { "Auto-Submitted": "auto-generated" },
        });
        return { ok: true, providerMessageId: info.messageId ?? null };
      } catch (error) {
        return describeSmtpError(error);
      } finally {
        transport.close();
      }
    },
  };
}
