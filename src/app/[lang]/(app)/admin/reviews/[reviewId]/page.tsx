import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { PageHeader, PageSkeleton, Panel } from "@/components/app-shell/page-header";
import { ActionForm } from "@/components/forms/action-form";
import { Pill } from "@/features/admin/components/admin-ui";
import { requireRole } from "@/features/auth/server/dal";
import { Stars } from "@/features/reviews/components/review-ui";
import { moderateReviewAction } from "@/features/reviews/server/actions";
import { getAdminReview, type AdminReviewView } from "@/features/reviews/server/moderation";
import { reviewIdSchema, reviewReportReasonLabels } from "@/features/reviews/types";
import { formatDateTime } from "@/lib/format";
import { getT } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Review") };
}

export default function AdminReviewPage(props: PageProps<"/[lang]/admin/reviews/[reviewId]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

const events: Record<AdminReviewView["history"][number]["type"], string> = {
  created: "Posted by the customer",
  edited: "Changed by the customer",
  hidden: "Taken down",
  restored: "Put back",
  kept: "Checked and kept",
};

async function Content({ params }: PageProps<"/[lang]/admin/reviews/[reviewId]">) {
  const t = await getT();
  const { reviewId } = await params;
  const user = await requireRole(["admin"], { from: `/admin/reviews/${reviewId}` });
  const id = reviewIdSchema.safeParse(reviewId);
  const review = id.success ? await getAdminReview(user, id.data) : null;
  if (!review) notFound();
  const hidden = review.status === "hidden";
  const reason = { name: "reason", type: "textarea" as const };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <Link href="/admin/reviews" className="inline-flex items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden="true" />{" "}{t("All reviews")}
      </Link>
      <PageHeader title={t("Review of {technicianName}", { technicianName: review.technicianName })} description={t("{serviceName}, by {customerName}.", { serviceName: t(review.serviceName), customerName: review.customerName })} />

      <div className="grid gap-5 lg:grid-cols-[1.5fr_1fr]">
        <div className="min-w-0 space-y-5">
          <Panel>
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-3">
                <Stars rating={review.rating} />
                <Pill tone={hidden ? "red" : review.reported ? "orange" : "grey"}>{hidden ? t("Taken down") : review.reported ? t("Reported") : t("Published")}</Pill>
              </div>
              <p className="text-sm break-words whitespace-pre-line text-foreground">{review.comment ?? t("No written feedback.")}</p>
              <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                <Link href={`/admin/jobs/${review.id}`} className="font-medium text-primary hover:underline">
                  {t("The completed job")}
                </Link>
                <Link href={`/admin/technician-applications/${review.technicianId}`} className="font-medium text-primary hover:underline">
                  {t("The technician's account")}
                </Link>
              </p>
            </div>
          </Panel>
          <Panel title={t("History")} description={t("Every version and decision is kept.")}>
            <ol className="space-y-4 text-sm">
              {review.history.map((e, i) => (
                <li key={`${e.at}-${i}`} className="space-y-1">
                  <p className="font-medium text-foreground">
                    {t(events[e.type])} <span className="font-normal text-muted-foreground">· {formatDateTime(new Date(e.at), t.locale)}</span>
                  </p>
                  {e.by === "customer" ? (
                    <p className="break-words whitespace-pre-line text-muted-foreground">
                      {e.rating}/5{e.comment ? `: ${e.comment}` : ""}
                    </p>
                  ) : (
                    <p className="break-words text-muted-foreground">{e.reason}</p>
                  )}
                </li>
              ))}
            </ol>
          </Panel>
        </div>
        <div className="min-w-0 space-y-5">
          <Panel title={t("Reports")}>
            {review.reports.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("Nobody has reported this review.")}</p>
            ) : (
              <ul className="space-y-4 text-sm">
                {review.reports.map((r) => (
                  <li key={r.id}>
                    <p className="font-medium text-foreground">{t(reviewReportReasonLabels[r.reason])}</p>
                    <p className="text-muted-foreground">
                      {t("By {value} · {createdAt}", { value: r.reporterRole === "technician" ? t("the technician") : t("a customer"), createdAt: formatDateTime(new Date(r.createdAt), t.locale) })}
                    </p>
                    {r.details ? <p className="mt-1 break-words whitespace-pre-line text-foreground">{r.details}</p> : null}
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          <Panel title={t("Decision")} description={t("The technician's rating follows straight away.")}>
            <div className="flex flex-wrap gap-2">
              {hidden || review.reported ? (
                <ActionForm
                  action={moderateReviewAction}
                  values={{ reviewId: review.id, decision: "keep" }}
                  openLabel={hidden ? t("Put it back") : t("Keep it up")}
                  title={hidden ? t("Put this review back") : t("Keep this review up")}
                  submitLabel={hidden ? t("Put it back") : t("Keep it up")}
                  tone="outline"
                  fields={[{ ...reason, label: hidden ? t("Reason (the customer sees this)") : t("Reason (for the team)") }]}
                />
              ) : null}
              {hidden ? null : (
                <ActionForm
                  action={moderateReviewAction}
                  values={{ reviewId: review.id, decision: "hide" }}
                  openLabel={t("Take it down")}
                  title={t("Take this review down")}
                  submitLabel={t("Take it down")}
                  tone="destructive"
                  fields={[{ ...reason, label: t("Reason (the customer sees this)") }]}
                />
              )}
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );
}
