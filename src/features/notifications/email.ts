import { siteConfig } from "@/config/site";

export type RenderedMessage = { subject: string; text: string; html: string };

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** One line, no control characters: safe as an email subject. */
const oneLine = (value: string) => value.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").trim();

/** Only paths inside this site become links. */
export function absoluteLink(link: string | null, publicUrl: string): string | null {
  if (!link || !link.startsWith("/") || link.startsWith("//") || link.includes("\\")) return null;
  return `${publicUrl}${link}`;
}

/** The email for a notification. Titles and bodies can quote what people typed, so everything is escaped. */
export function renderEmail(
  notification: { title: string; body: string; link: string | null },
  publicUrl: string,
): RenderedMessage {
  const subject = oneLine(notification.title).slice(0, 150);
  const body = notification.body.trim().slice(0, 1000);
  const url = absoluteLink(notification.link, publicUrl);
  const footer = `You're receiving this because of activity on your ${siteConfig.name} account. ${siteConfig.name} never asks for your password or card details by email.`;

  const text = [subject, body, url ? `Open it in ${siteConfig.name}: ${url}` : null, `--\n${footer}`]
    .filter(Boolean)
    .join("\n\n");
  const html = `<!doctype html>
<html lang="en">
<body style="margin:0;padding:24px;background:#f6f4ef;font-family:Arial,Helvetica,sans-serif;color:#1c2433">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;padding:28px">
<tr><td>
<p style="margin:0 0 20px;font-size:14px;font-weight:bold;color:#007b6f">${escapeHtml(siteConfig.name)}</p>
<h1 style="margin:0 0 12px;font-size:20px;line-height:1.35">${escapeHtml(subject)}</h1>
${body ? `<p style="margin:0 0 20px;font-size:15px;line-height:1.55;white-space:pre-line">${escapeHtml(body)}</p>` : ""}
${url ? `<p style="margin:0 0 24px"><a href="${escapeHtml(url)}" style="display:inline-block;background:#007b6f;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:8px;font-size:15px;font-weight:bold">Open in ${escapeHtml(siteConfig.name)}</a></p>` : ""}
<p style="margin:0;border-top:1px solid #e5e2da;padding-top:16px;font-size:12px;line-height:1.5;color:#667085">${escapeHtml(footer)}</p>
</td></tr></table>
</td></tr></table>
</body>
</html>`;
  return { subject, text, html };
}
