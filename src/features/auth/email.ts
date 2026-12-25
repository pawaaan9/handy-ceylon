import { renderLayout, type RenderedMessage } from "@/features/notifications/email";
import { english, type Translator } from "@/i18n/translate";

/**
 * A first name to greet someone by, or null. Anyone can sign up with somebody
 * else's address and any "name", so only a plain word is ever repeated in the
 * email: no web addresses, no sentences.
 */
export function greetingName(displayName: string | null | undefined): string | null {
  const first = displayName?.trim().split(/\s+/)[0] ?? "";
  return /^[\p{L}\p{M}'’-]{1,30}$/u.test(first) ? first : null;
}

const hello = (displayName: string | null | undefined, t: Translator) => {
  const name = greetingName(displayName);
  return name ? t("Hi {name},", { name }) : t("Hello,");
};
const safety = "Handy Ceylon never asks for your password or card details by email.";

export function renderVerificationEmail(displayName: string | null | undefined, url: string, t: Translator = english): RenderedMessage {
  return renderLayout(
    {
      art: "account",
      subject: t("Verify your email for Handy Ceylon"),
      eyebrow: t("Welcome to Handy Ceylon"),
      title: t("Verify your email address"),
      preview: t("One press and your email address is confirmed."),
      paragraphs: [hello(displayName, t), t("Thanks for joining us. Press the button to confirm that this email address is yours.")],
      action: { label: t("Verify my email"), url },
      showAddress: true,
      points: {
        title: t("Once it's verified"),
        items: [t("You can get booking and payment updates by email."), t("You can apply to work as a technician.")],
      },
      note: t("Didn't create an account with Handy Ceylon? You can ignore this email."),
      footer: t(safety),
    },
    t,
  );
}

export function renderPasswordResetEmail(displayName: string | null | undefined, url: string, t: Translator = english): RenderedMessage {
  return renderLayout(
    {
      art: "security",
      subject: t("Reset your Handy Ceylon password"),
      eyebrow: t("Account security"),
      title: t("Choose a new password"),
      preview: t("Your link to choose a new password. It expires in 1 hour."),
      paragraphs: [
        hello(displayName, t),
        t("We received a request to reset the password of your Handy Ceylon account. Press the button to choose a new one. The link works once and expires in 1 hour."),
      ],
      action: { label: t("Choose a new password"), url },
      showAddress: true,
      note: t("Didn't ask for this? You can ignore this email. Your password stays the same."),
      footer: t(safety),
    },
    t,
  );
}
