import type { Metadata } from "next";
import Link from "next/link";

import { AuthShell } from "@/features/auth/components/auth-shell";
import { ForgotPasswordForm } from "@/features/auth/components/forgot-password-form";
import { authRoutes } from "@/features/auth/redirects";
import { getT } from "@/i18n/server";
import { useT } from "#i18n";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Reset your password") };
}

export default function ForgotPasswordPage() {
  const t = useT();
  return (
    <AuthShell
      art="secure"
      title={t("Reset your password")}
      description={t("Enter the email address you use for Handy Ceylon and we'll send you a reset link. Signed up with a mobile number? Log in with your number instead.")}
      footer={
        <>
          {t.rich("Remembered it? <a>Back to log in</a>", { a: (text) => <Link href={authRoutes.login} className="font-semibold text-primary hover:underline">{text}</Link> })}
        </>
      }
    >
      <ForgotPasswordForm />
    </AuthShell>
  );
}
