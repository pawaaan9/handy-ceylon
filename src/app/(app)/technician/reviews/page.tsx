import { Star } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { PageHeader, PageSkeleton, Panel } from "@/components/app-shell/page-header";
import { EmptyState, Pager, SectionError } from "@/components/app-shell/states";
import { requireRole } from "@/features/auth/server/dal";
import { RatingBreakdown, ReviewList } from "@/features/reviews/components/review-ui";
import { reportedBy } from "@/features/reviews/server/moderation";
import { getRating, listTechnicianReviews } from "@/features/reviews/server/repository";
import { parsePageRequest } from "@/lib/pagination";

export const metadata: Metadata = { title: "Reviews" };

export default function TechnicianReviewsPage(props: PageProps<"/technician/reviews">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ searchParams }: PageProps<"/technician/reviews">) {
  const user = await requireRole(["technician"], { from: "/technician/reviews" });
  const params = await searchParams;
  const page = parsePageRequest(params);
  const loaded = await Promise.all([getRating(user.uid), listTechnicianReviews(user.uid, page)]).catch((error) => {
    console.error("[reviews] technician list failed", error);
    return null;
  });
  const reported = loaded ? await reportedBy(user.uid, loaded[1].items.map((r) => r.id)).catch(() => new Set<string>()) : new Set<string>();

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        title="Reviews"
        description="From customers whose jobs you completed. You can't change a review, but you can report one that's abusive or dishonest."
      />
      {!loaded ? (
        <SectionError>We couldn&apos;t load your reviews. Refresh the page to try again.</SectionError>
      ) : loaded[1].items.length === 0 && !page.after ? (
        <EmptyState icon={Star} title="No reviews yet">
          <p>Customers can review a job once they&apos;ve confirmed it&apos;s finished.</p>
        </EmptyState>
      ) : (
        <>
          <Panel>
            <RatingBreakdown {...loaded[0]} />
          </Panel>
          <Panel>
            <ReviewList reviews={loaded[1].items} reported={reported} />
          </Panel>
          <Pager basePath="/technician/reviews" params={params} page={page} result={loaded[1]} noun="reviews" />
        </>
      )}
    </div>
  );
}
