import { siteConfig } from "@/config/site";

import { defaultLocale, type Locale } from "@/i18n/config";
import { english, type Translator } from "@/i18n/translate";

import { emailArt, type EmailArt } from "./email-art";

/** A picture that travels inside the message; the HTML shows it as `cid:<cid>`. */
export type EmailImage = { cid: string; filename: string; base64: string };
export type RenderedMessage = { subject: string; text: string; html: string; images: EmailImage[] };

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** One line, no control characters: safe as an email subject. */
const oneLine = (value: string) => value.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").trim();

/** Only paths inside this site become links. Languages other than English are named in the address, for whatever device it opens on. */
export function absoluteLink(link: string | null, publicUrl: string, locale: Locale = defaultLocale): string | null {
  if (!link || !link.startsWith("/") || link.startsWith("//") || link.includes("\\")) return null;
  return `${publicUrl}${locale === defaultLocale ? "" : `/${locale}`}${link}`;
}

/** The site's colours (globals.css) as hex, because mail programs don't know oklch or CSS variables. */
const color = {
  page: "#fdf8ee",
  card: "#ffffff",
  border: "#e1e6eb",
  teal: "#00786c",
  navy: "#121f37",
  text: "#152137",
  muted: "#596475",
  tealSoft: "#e2f9f5",
  sand: "#fbedd5",
};
const font = "Sora,'Noto Serif Sinhala','Noto Sans Tamil','Segoe UI',Helvetica,Arial,sans-serif";
const headerColor: Record<EmailArt, string> = { account: color.teal, security: color.navy, updates: color.navy };

export type EmailContent = {
  art: EmailArt;
  subject: string;
  /** Small line above the title. */
  eyebrow: string;
  title: string;
  /** What the inbox shows after the subject. Defaults to the first paragraph. */
  preview?: string;
  /** Plain text. Line breaks are kept. */
  paragraphs: string[];
  action: { label: string; url: string } | null;
  /** Repeats the button's address as text, for mail programs that block buttons. */
  showAddress?: boolean;
  /** A short list in a tinted box. */
  points?: { title: string; items: string[] };
  /** A quiet line under everything else, e.g. what to do if this wasn't you. */
  note?: string;
  footer: string;
};

/**
 * Every email the app sends uses this layout: the drawn header, then one flat
 * box like the site's own. Tables and inline styles, because that is what mail
 * programs understand. All text is escaped here, so callers pass plain text,
 * already in the reader's language.
 */
export function renderLayout(content: EmailContent, t: Translator = english): RenderedMessage {
  const { action, points, note } = content;
  const paragraphs = content.paragraphs.map((p) => p.trim()).filter(Boolean);

  const text = [
    content.title,
    ...paragraphs,
    action ? `${action.label}: ${action.url}` : null,
    points ? [points.title, ...points.items.map((item) => `- ${item}`)].join("\n") : null,
    note ?? null,
    `--\n${content.footer}`,
  ]
    .filter(Boolean)
    .join("\n\n");

  const p = (value: string, style: string) => `<p style="margin:0 0 16px;font-family:${font};white-space:pre-line;${style}">${escapeHtml(value)}</p>`;
  const button = action
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 24px"><tr><td bgcolor="${color.teal}" style="background:${color.teal};border-radius:6px"><a href="${escapeHtml(action.url)}" style="display:inline-block;padding:14px 26px;font-family:${font};font-size:15px;line-height:20px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:6px">${escapeHtml(action.label)}</a></td></tr></table>`
    : "";
  const list = points
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 24px"><tr><td bgcolor="${color.tealSoft}" style="background:${color.tealSoft};border-radius:8px;padding:18px 20px 8px">
${p(points.title, `margin-bottom:10px;font-size:14px;line-height:20px;font-weight:600;color:${color.text}`)}
<table role="presentation" cellpadding="0" cellspacing="0">${points.items
        .map(
          (item) =>
            `<tr><td valign="top" style="padding:0 12px 10px 0"><div style="width:20px;height:20px;border-radius:4px;background:${color.teal};color:#ffffff;font-family:Arial,sans-serif;font-size:13px;line-height:20px;text-align:center">&#10003;</div></td><td valign="top" style="padding:0 0 10px;font-family:${font};font-size:14px;line-height:20px;color:${color.text}">${escapeHtml(item)}</td></tr>`,
        )
        .join("")}</table>
</td></tr></table>`
    : "";
  const address =
    action && content.showAddress
      ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 24px"><tr><td bgcolor="${color.sand}" style="background:${color.sand};border-radius:8px;padding:14px 20px;font-family:${font};font-size:12px;line-height:18px;color:${color.text}">${escapeHtml(t("Button not working? Copy this address into your browser:"))}<br><span style="word-break:break-all;color:${color.muted}">${escapeHtml(action.url)}</span></td></tr></table>`
      : "";

  const cid = `${content.art}@handy-ceylon`;
  const html = `<!doctype html>
<html lang="${t.locale}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${escapeHtml(content.subject)}</title>
<style>@media (max-width:480px){.pad{padding:24px 20px 8px!important}.foot{padding:16px 20px!important}}</style>
</head>
<body style="margin:0;padding:0;background:${color.page}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(content.preview ?? paragraphs[0] ?? content.title)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${color.page}" style="background:${color.page}"><tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:${color.card};border:1px solid ${color.border};border-radius:8px;border-collapse:separate;overflow:hidden">
<tr><td bgcolor="${headerColor[content.art]}" style="background:${headerColor[content.art]};border-radius:7px 7px 0 0"><img src="cid:${cid}" width="600" alt="${escapeHtml(siteConfig.name)}" style="display:block;width:100%;height:auto;border:0;border-radius:7px 7px 0 0;font-family:${font};font-size:22px;line-height:64px;font-weight:600;color:#ffffff;text-indent:28px"></td></tr>
<tr><td class="pad" style="padding:32px 32px 8px">
${p(content.eyebrow, `margin-bottom:6px;font-size:12px;line-height:18px;font-weight:600;${t.locale === defaultLocale ? "letter-spacing:1.4px;" : ""}text-transform:uppercase;color:${color.teal}`)}
<h1 style="margin:0 0 14px;font-family:${font};font-size:24px;line-height:32px;font-weight:600;color:${color.text}">${escapeHtml(content.title)}</h1>
${paragraphs.map((value) => p(value, `font-size:15px;line-height:24px;color:${color.text}`)).join("\n")}
${button}
${list}
${address}
${note ? p(note, `margin-bottom:24px;font-size:13px;line-height:20px;color:${color.muted}`) : ""}
</td></tr>
<tr><td class="foot" style="padding:18px 32px;border-top:1px solid ${color.border};font-family:${font};font-size:12px;line-height:18px;color:${color.muted}">${escapeHtml(content.footer)}</td></tr>
</table>
</td></tr></table>
</body>
</html>`;
  return {
    subject: content.subject,
    text,
    html,
    images: [{ cid, filename: "handy-ceylon.png", base64: emailArt[content.art] }],
  };
}

/** What the page behind a link is about, for the line above the title and the button. */
const areas: [path: RegExp, eyebrow: string, button: string][] = [
  [/\/payments(\/|$)/, "Payment", "View payment"],
  [/\/bookings(\/|$)/, "Booking", "View booking"],
  [/\/jobs(\/|$)/, "Job", "View job"],
  [/\/requests(\/|$)/, "Service request", "View request"],
  [/\/support(\/|$)/, "Support", "View case"],
  [/\/reviews(\/|$)/, "Review", "View review"],
  [/\/(application|technician-applications)(\/|$)/, "Application", "View application"],
];

/** The email for a notification. Titles and bodies can quote what people typed. */
export function renderEmail(
  notification: { title: string; body: string; link: string | null },
  publicUrl: string,
  t: Translator = english,
): RenderedMessage {
  const subject = oneLine(t.message(notification.title)).slice(0, 150);
  const url = absoluteLink(notification.link, publicUrl, t.locale);
  const [, eyebrow, label] = areas.find(([path]) => url && path.test(notification.link!)) ?? [null, "Update", "Open Handy Ceylon"];
  return renderLayout(
    {
      art: "updates",
      subject,
      eyebrow: t(eyebrow),
      title: subject,
      paragraphs: [t.message(notification.body.trim()).slice(0, 1000)],
      action: url ? { label: t(label), url } : null,
      footer: `${t("You're receiving this because of activity on your Handy Ceylon account.")} ${t("Handy Ceylon never asks for your password or card details by email.")}`,
    },
    t,
  );
}
