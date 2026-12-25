import { LifeBuoy } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { PageHeader, PageSkeleton } from "@/components/app-shell/page-header";
import { EmptyState, Pager, SectionError } from "@/components/app-shell/states";
import { requireRole } from "@/features/auth/server/dal";
import { listBookingsPage } from "@/features/bookings/server/repository";
import { CaseList } from "@/features/support/components/case-ui";
import { ReportIssue } from "@/features/support/components/report-issue";
import { listOwnCases } from "@/features/support/server/repository";
import { parsePageRequest } from "@/lib/pagination";
import { getT } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Help and support") };
}

export default function CustomerSupportPage(props: PageProps<"/[lang]/customer/support">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ searchParams }: PageProps<"/[lang]/customer/support">) {
  const t = await getT();
  const user = await requireRole(["customer"], { from: "/customer/support" });
  const params = await searchParams;
  const page = parsePageRequest(params);
  const [result, bookings] = await Promise.all([
    listOwnCases(user.uid, page).catch((error) => {
      console.error("[support] customer list failed", error);
      return null;
    }),
    // What an issue can be about.
    listBookingsPage({ role: "customer", uid: user.uid }, "all", { after: null, trail: [] }, 50)
      .then((found) => found.items)
      .catch((error) => {
        console.error("[support] bookings failed", error);
        return [];
      }),
  ]);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        title={t("Help and support")}
        description={t("Problems you've reported to Handy Ceylon, and where each one stands.")}
        actions={
          bookings.length > 0 ? (
            <ReportIssue uid={user.uid} bookings={bookings.map(({ id, title, createdAt }) => ({ id, title, createdAt }))} />
          ) : undefined
        }
      />
      {result === null ? (
        <SectionError>{t("We couldn't load your cases. Refresh the page to try again.")}</SectionError>
      ) : result.items.length === 0 ? (
        <EmptyState icon={LifeBuoy} title={t("Nothing reported")}>
          <p>
            {bookings.length > 0
              ? t("If something goes wrong with a booking, a payment or a technician, tell us and follow it here.")
              : t("You can report an issue about a booking once a technician has taken your job.")}
          </p>
        </EmptyState>
      ) : (
        <>
          <CaseList cases={result.items} />
          <Pager basePath="/customer/support" params={params} page={page} result={result} noun={t("cases")} />
        </>
      )}
    </div>
  );
}
