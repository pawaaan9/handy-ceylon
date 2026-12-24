import { ArrowLeft, Radio } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { PageSkeleton, Panel } from "@/components/app-shell/page-header";
import { Pager, SectionError } from "@/components/app-shell/states";
import { Button } from "@/components/ui/button";
import { requireRole } from "@/features/auth/server/dal";
import { getCatalogue } from "@/features/catalogue/server/queries";
import { RatingBreakdown, ReviewList } from "@/features/reviews/components/review-ui";
import { reportedBy } from "@/features/reviews/server/moderation";
import { getRating, listTechnicianReviews } from "@/features/reviews/server/repository";
import {
  RatingSummary,
  TechnicianAvatar,
  VerifiedBadge,
  scheduleSummary,
} from "@/features/technicians/components/directory-ui";
import { getDirectoryTechnician } from "@/features/technicians/server/directory";
import { languageLabels } from "@/features/technicians/types";
import { formatDate, formatLkr } from "@/lib/format";
import { parsePageRequest, type PageRequest } from "@/lib/pagination";

export const metadata: Metadata = { title: "Technician profile" };

const idPattern = /^[A-Za-z0-9_-]{1,128}$/;

export default function TechnicianProfilePage(props: PageProps<"/customer/technicians/[technicianId]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

async function loadReviews(viewerUid: string, technicianId: string, page: PageRequest) {
  const [rating, list] = await Promise.all([getRating(technicianId), listTechnicianReviews(technicianId, page)]);
  return { rating, list, reported: await reportedBy(viewerUid, list.items.map((r) => r.id)) };
}

async function Content({ params, searchParams }: PageProps<"/customer/technicians/[technicianId]">) {
  const [{ technicianId }, query] = await Promise.all([params, searchParams]);
  const page = parsePageRequest(query);
  const user = await requireRole(["customer"], { from: `/customer/technicians/${technicianId}` });
  if (!idPattern.test(technicianId)) notFound();
  const [t, catalogue] = await Promise.all([getDirectoryTechnician(technicianId), getCatalogue()]);
  // Unknown, pending, rejected or suspended technicians all look the same: not listed.
  if (!t) notFound();
  const reviews = await loadReviews(user.uid, t.uid, page).catch((error) => {
    console.error("[directory] reviews failed", error);
    return null;
  });

  const categories = catalogue.status === "ok" ? catalogue.catalogue.categories : [];
  const services = catalogue.status === "ok" ? catalogue.catalogue.services : [];
  const categoryName = (id: string) => categories.find((c) => c.id === id)?.name ?? id;
  const serviceName = (id: string) => services.find((s) => s.id === id)?.name ?? id;
  const requestHref = t.categoryIds.length === 1 ? `/customer/requests/new?category=${t.categoryIds[0]}` : "/customer/requests/new";

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <Link href="/customer/technicians" className="inline-flex items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden="true" /> Back to technicians
      </Link>

      <section className="flex flex-col gap-5 rounded-xl border bg-card p-5 sm:flex-row sm:items-start sm:p-6">
        <TechnicianAvatar t={t} size="lg" />
        <div className="min-w-0 flex-1 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold text-foreground sm:text-3xl">{t.displayName}</h1>
            <VerifiedBadge />
          </div>
          <p className="text-sm text-muted-foreground">
            Based in {t.city}, {t.district}
            {t.approvedAt ? ` · on Handy Ceylon since ${formatDate(t.approvedAt)}` : ""}
          </p>
          <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-foreground">
            <RatingSummary t={t} />
            <span>{t.yearsOfExperience} years’ experience</span>
            <span>{t.completedJobs > 0 ? `${t.completedJobs} job${t.completedJobs === 1 ? "" : "s"} completed on Handy Ceylon` : "No jobs completed on Handy Ceylon yet"}</span>
          </div>
          {t.online ? (
            <p className="inline-flex items-center gap-1.5 rounded-full bg-urgent-soft px-3 py-1 text-sm font-semibold text-urgent">
              <Radio className="size-4" aria-hidden="true" /> Online now for urgent jobs
            </p>
          ) : null}
          <div className="flex flex-wrap gap-3 pt-1">
            <Button asChild size="lg">
              <Link href={requestHref}>Request a service</Link>
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Requests go to every verified technician who covers your service and district. Prices come in their offer or
            quotation, and nothing is booked until you accept one.
          </p>
        </div>
      </section>

      {t.bio ? (
        <Panel title="About">
          <p className="whitespace-pre-line text-sm text-foreground">{t.bio}</p>
        </Panel>
      ) : null}

      <div className="grid gap-6 md:grid-cols-2">
        <Panel title="Services">
          <ul className="space-y-3 text-sm">
            {t.categoryIds.map((c) => {
              const chosen = t.servicesByCategory[c] ?? [];
              return (
                <li key={c}>
                  <p className="font-medium text-foreground">{categoryName(c)}</p>
                  <p className="text-muted-foreground">{chosen.length ? chosen.map(serviceName).join(", ") : "All services in this category"}</p>
                </li>
              );
            })}
          </ul>
          {t.skills.length ? (
            <p className="mt-4 text-sm text-muted-foreground">
              <span className="font-medium text-foreground">Skills:</span> {t.skills.join(", ")}
            </p>
          ) : null}
        </Panel>

        <Panel title="Service area">
          <p className="text-sm text-foreground">{t.serviceDistricts.join(", ")}</p>
          {t.travelRadiusKm ? (
            <p className="mt-2 text-sm text-muted-foreground">Travels up to {t.travelRadiusKm} km from {t.city}.</p>
          ) : null}
          <p className="mt-4 text-sm text-muted-foreground">
            <span className="font-medium text-foreground">Usual working hours:</span> {scheduleSummary(t)}
          </p>
          {t.baseVisitFeeLkr !== null ? (
            <p className="mt-2 text-sm text-muted-foreground">
              <span className="font-medium text-foreground">Usual visit fee:</span>{" "}
              {t.baseVisitFeeLkr > 0 ? formatLkr(t.baseVisitFeeLkr) : "Free"} — each offer states the actual fee.
            </p>
          ) : null}
        </Panel>
      </div>

      {t.qualifications || t.certifications.length || t.languages.length ? (
        <Panel title="Qualifications">
          <dl className="grid gap-4 text-sm sm:grid-cols-2">
            {t.qualifications ? (
              <div>
                <dt className="font-medium text-foreground">Training and qualifications</dt>
                <dd className="whitespace-pre-line text-muted-foreground">{t.qualifications}</dd>
              </div>
            ) : null}
            {t.certifications.length ? (
              <div>
                <dt className="font-medium text-foreground">Certifications</dt>
                <dd>
                  <ul className="space-y-1 text-muted-foreground">
                    {t.certifications.map((c, i) => (
                      <li key={i}>
                        {c.name}
                        {c.issuer ? `, ${c.issuer}` : ""}
                        {c.year ? ` (${c.year})` : ""}
                      </li>
                    ))}
                  </ul>
                </dd>
              </div>
            ) : null}
            {t.languages.length ? (
              <div>
                <dt className="font-medium text-foreground">Languages</dt>
                <dd className="text-muted-foreground">{t.languages.map((l) => languageLabels[l]).join(", ")}</dd>
              </div>
            ) : null}
          </dl>
          <p className="mt-4 text-xs text-muted-foreground">
            Handy Ceylon checked this technician&apos;s identity documents before approving them. Qualifications are as
            the technician described them.
          </p>
        </Panel>
      ) : null}

      <Panel title="Reviews" description="Only customers who completed a booking with this technician can leave a review.">
        {reviews === null ? (
          <SectionError>We couldn&apos;t load reviews. Refresh the page to try again.</SectionError>
        ) : reviews.list.items.length === 0 && !page.after ? (
          <p className="text-sm text-muted-foreground">No reviews yet.</p>
        ) : (
          <div className="space-y-6">
            <RatingBreakdown {...reviews.rating} />
            <ReviewList reviews={reviews.list.items} reported={reviews.reported} />
            <Pager basePath={`/customer/technicians/${t.uid}`} params={query} page={page} result={reviews.list} noun="reviews" />
          </div>
        )}
      </Panel>
    </div>
  );
}
