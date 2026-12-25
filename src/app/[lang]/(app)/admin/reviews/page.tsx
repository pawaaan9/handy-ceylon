import type { Metadata } from "next";
import { Suspense } from "react";

import { FilterChips } from "@/components/app-shell/filter-chips";
import { PageHeader, PageSkeleton } from "@/components/app-shell/page-header";
import { Pager, SectionError } from "@/components/app-shell/states";
import { AdminTable, Pill, Stack } from "@/features/admin/components/admin-ui";
import { requireRole } from "@/features/auth/server/dal";
import { Stars } from "@/features/reviews/components/review-ui";
import { countReportedReviews, listReviewsPage, reviewFilters } from "@/features/reviews/server/moderation";
import { formatDate } from "@/lib/format";
import { parsePageRequest } from "@/lib/pagination";
import { getT } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Reviews") };
}

export default function AdminReviewsPage(props: PageProps<"/[lang]/admin/reviews">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ searchParams }: PageProps<"/[lang]/admin/reviews">) {
  const t = await getT();
  const user = await requireRole(["admin"], { from: "/admin/reviews" });
  const params = await searchParams;
  const filter = reviewFilters.find((f) => f === params.status) ?? "reported";
  const page = parsePageRequest(params);
  const [result, reported] = await Promise.all([
    listReviewsPage(user, filter, page).catch((error) => {
      console.error("[admin] review list failed", error);
      return null;
    }),
    countReportedReviews(user).catch(() => undefined),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("Reviews")}
        description={t("Take down a review only when it breaks the rules, never because it's critical. Nobody can change what a customer wrote.")}
      >
        <FilterChips
          label={t("Filter reviews")}
          basePath="/admin/reviews"
          params={params}
          param="status"
          current={filter}
          defaultValue="reported"
          options={[
            { value: "reported", label: t("Reported"), count: reported },
            { value: "published", label: t("Published") },
            { value: "hidden", label: t("Taken down") },
          ]}
        />
      </PageHeader>
      {result === null ? (
        <SectionError>{t("We couldn't load reviews. Refresh the page to try again.")}</SectionError>
      ) : (
        <>
          <AdminTable
            caption={t("Reviews")}
            columns={[{ label: t("Review") }, { label: t("Technician") }, { label: t("Customer") }, { label: t("Posted") }, { label: t("Status") }]}
            rows={result.items.map((r) => ({
              key: r.id,
              href: `/admin/reviews/${r.id}`,
              cells: [
                <Stack key="r" main={<Stars rating={r.rating} />} sub={r.comment ? r.comment.slice(0, 80) : t("No written feedback")} />,
                r.technicianName,
                r.customerName,
                formatDate(r.createdAt, t.locale),
                <Pill key="s" tone={r.status === "hidden" ? "red" : r.reported ? "orange" : "grey"}>
                  {r.status === "hidden" ? t("Taken down") : r.reported ? t("Reported") : t("Published")}
                </Pill>,
              ],
            }))}
            empty={{
              title: filter === "reported" ? t("No reported reviews") : t("No reviews here"),
              description: t("Customers can review a job once it's completed."),
            }}
          />
          <Pager basePath="/admin/reviews" params={params} page={page} result={result} noun={t("reviews")} />
        </>
      )}
    </div>
  );
}
