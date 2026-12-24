import { siteConfig } from "@/config/site";
import { renderLayout, type RenderedMessage } from "@/features/notifications/email";

/**
 * A first name to greet someone by, or null. Anyone can sign up with somebody
 * else's address and any "name", so only a plain word is ever repeated in the
 * email: no web addresses, no sentences.
 */
export function greetingName(displayName: string | null | undefined): string | null {
  const first = displayName?.trim().split(/\s+/)[0] ?? "";
  return /^[\p{L}\p{M}'’-]{1,30}$/u.test(first) ? first : null;
}

const hello = (displayName: string | null | undefined) => {
  const name = greetingName(displayName);
  return name ? `Hi ${name},` : "Hello,";
};
const safety = `${siteConfig.name} never asks for your password or card details by email.`;

export function renderVerificationEmail(displayName: string | null | undefined, url: string): RenderedMessage {
  return renderLayout({
    art: "account",
    subject: `Verify your email for ${siteConfig.name}`,
    eyebrow: `Welcome to ${siteConfig.name}`,
    title: "Verify your email address",
    preview: "One press and your email address is confirmed.",
    paragraphs: [hello(displayName), "Thanks for joining us. Press the button to confirm that this email address is yours."],
    action: { label: "Verify my email", url },
    showAddress: true,
    points: {
      title: "Once it's verified",
      items: ["You can get booking and payment updates by email.", "You can apply to work as a technician."],
    },
    note: `Didn't create an account with ${siteConfig.name}? You can ignore this email.`,
    footer: safety,
  });
}

export function renderPasswordResetEmail(displayName: string | null | undefined, url: string): RenderedMessage {
  return renderLayout({
    art: "security",
    subject: `Reset your ${siteConfig.name} password`,
    eyebrow: "Account security",
    title: "Choose a new password",
    preview: "Your link to choose a new password. It expires in 1 hour.",
    paragraphs: [
      hello(displayName),
      `We received a request to reset the password of your ${siteConfig.name} account. Press the button to choose a new one. The link works once and expires in 1 hour.`,
    ],
    action: { label: "Choose a new password", url },
    showAddress: true,
    note: "Didn't ask for this? You can ignore this email. Your password stays the same.",
    footer: safety,
  });
}
