import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { AuthShell, AuthShellSkeleton } from "@/features/auth/components/auth-shell";
import { SignUpPanel } from "@/features/auth/components/signup-panel";
import { authRoutes, safeNextPath, technicianRoutes } from "@/features/auth/redirects";
import { getCurrentUser, homePathForUser } from "@/features/auth/server/dal";
import { getT } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Create an account") };
}

export default function SignUpPage(props: PageProps<"/[lang]/signup">) {
  return (
    <Suspense fallback={<AuthShellSkeleton />}>
      <SignUpGate {...props} />
    </Suspense>
  );
}

async function SignUpGate({ searchParams }: PageProps<"/[lang]/signup">) {
  const t = await getT();
  const params = await searchParams;
  const next = safeNextPath(typeof params.next === "string" ? params.next : null);
  const user = await getCurrentUser();
  if (user) redirect(await homePathForUser(user));

  const applying = next === technicianRoutes.register;
  const loginHref = next ? `${authRoutes.login}?next=${encodeURIComponent(next)}` : authRoutes.login;

  return (
    <AuthShell
      art={applying ? "technician" : "join"}
      title={applying ? t("Create your account to apply") : t("Create your account")}
      description={
        applying
          ? t("Technicians start with a standard account. After you verify your email, you can submit your application.")
          : t("Book trusted technicians across Sri Lanka and track every job in one place.")
      }
      footer={
        <>
          {t.rich("Already have an account? <a>Log in</a>", { a: (text) => <Link href={loginHref} className="font-semibold text-primary hover:underline">{text}</Link> })}
        </>
      }
    >
      <SignUpPanel next={next} />
    </AuthShell>
  );
}
