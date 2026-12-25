import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { AuthShell, AuthShellSkeleton } from "@/features/auth/components/auth-shell";
import { LoginPanel } from "@/features/auth/components/login-panel";
import { authRoutes, postLoginPath, safeNextPath } from "@/features/auth/redirects";
import { getApplicationStatus, getCurrentUser } from "@/features/auth/server/dal";
import { getT } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Log in") };
}

const notices: Record<string, string> = {
  "signed-out": "You have been logged out.",
  expired: "Your session has expired. Please log in again.",
};

export default function LoginPage(props: PageProps<"/[lang]/login">) {
  return (
    <Suspense fallback={<AuthShellSkeleton />}>
      <LoginGate {...props} />
    </Suspense>
  );
}

async function LoginGate({ searchParams }: PageProps<"/[lang]/login">) {
  const t = await getT();
  const params = await searchParams;
  const next = safeNextPath(typeof params.next === "string" ? params.next : null);
  const user = await getCurrentUser();
  if (user) {
    const applicationStatus = user.role === "customer" ? await getApplicationStatus(user.uid) : null;
    redirect(user.role ? postLoginPath({ role: user.role, applicationStatus }, next) : authRoutes.completeProfile);
  }
  const notice = typeof params.reason === "string" ? (notices[params.reason] ?? null) : null;
  const signUpHref = next ? `${authRoutes.signUp}?next=${encodeURIComponent(next)}` : authRoutes.signUp;

  return (
    <AuthShell
      art="welcome"
      title={t("Welcome back")}
      description={t("Log in to manage your bookings, addresses and quotations.")}
      footer={
        <>
          {t.rich("New to Handy Ceylon? <a>Create an account</a>", { a: (text) => <Link href={signUpHref} className="font-semibold text-primary hover:underline">{text}</Link> })}
        </>
      }
    >
      <LoginPanel next={next} notice={notice} />
    </AuthShell>
  );
}
