import type { Metadata } from "next";
import { Suspense } from "react";

import {
  AppHeader,
  AppHeaderSkeleton,
  AppSidebar,
  AppSidebarSkeleton,
} from "@/components/app-shell/app-header";
import { PageSkeleton } from "@/components/app-shell/page-header";
import { SkipLink } from "@/components/layout/skip-link";
import { Toaster } from "@/components/ui/sonner";
import { FirebaseAuthProvider } from "@/features/auth/components/firebase-auth-provider";
import { getCurrentUser } from "@/features/auth/server/dal";
import { LiveNotificationsProvider, NotificationListener } from "@/features/notifications/live";

/** Personal pages: search engines have no use for them. */
export const metadata: Metadata = { robots: { index: false, follow: false } };

/**
 * Shell for signed-in areas. Authorization is NOT decided here (layouts don't
 * re-render on navigation): every page calls requireUser/requireRole itself.
 */
export default function AppLayout({ children }: LayoutProps<"/[lang]">) {
  return (
    <LiveNotificationsProvider>
      <SkipLink />
      <div className="flex min-h-dvh flex-1 bg-sand/40 text-sm">
        <Suspense fallback={<AppSidebarSkeleton />}>
          <AppSidebar />
        </Suspense>
        <div className="flex min-w-0 flex-1 flex-col">
          <Suspense fallback={<AppHeaderSkeleton />}>
            <AppHeader />
          </Suspense>
          <main id="main" className="flex-1 px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
            <div className="mx-auto w-full max-w-6xl">
              <Suspense fallback={<PageSkeleton />}>
                <ClientAuth>{children}</ClientAuth>
              </Suspense>
            </div>
          </main>
        </div>
      </div>
      <Toaster theme="light" position="top-right" closeButton />
    </LiveNotificationsProvider>
  );
}

/** Keeps the browser Firebase SDK aligned with the server session. */
async function ClientAuth({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) return children;
  return (
    <FirebaseAuthProvider uid={user.uid} role={user.role}>
      {user.role ? <NotificationListener uid={user.uid} /> : null}
      {children}
    </FirebaseAuthProvider>
  );
}
