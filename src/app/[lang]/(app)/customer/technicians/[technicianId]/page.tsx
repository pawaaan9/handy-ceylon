import { ArrowLeft, Radio } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { PageHeader, PageSkeleton, Panel } from "@/components/app-shell/page-header";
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
import { getT } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Technician profile") };
}

const idPattern = /^[A-Za-z0-9_-]{1,128}$/;

export default function TechnicianProfilePage(props: PageProps<"/[lang]/customer/technicians/[technicianId]">) {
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

async function Content({ params, searchParams }: PageProps<"/[lang]/customer/technicians/[technicianId]">) {
  const t = await getT();
  const [{ technicianId }, query] = await Promise.all([params, searchParams]);
  const page = parsePageRequest(query);
  const user = await requireRole(["customer"], { from: `/customer/technicians/${technicianId}` });
  if (!idPattern.test(technicianId)) notFound();
  const [tech, catalogue] = await Promise.all([getDirectoryTechnician(technicianId), getCatalogue()]);
  // Unknown, pending, rejected or suspended technicians all look the same: not listed.
  if (!tech) notFound();
  const reviews = await loadReviews(user.uid, tech.uid, page).catch((error) => {
    console.error("[directory] reviews failed", error);
    return null;
  });

  const categories = catalogue.status === "ok" ? catalogue.catalogue.categories : [];
  const services = catalogue.status === "ok" ? catalogue.catalogue.services : [];
  const categoryName = (id: string) => categories.find((c) => c.id === id)?.name ?? id;
  const serviceName = (id: string) => services.find((s) => s.id === id)?.name ?? id;
  const requestHref = tech.categoryIds.length === 1 ? `/customer/requests/new?category=${tech.categoryIds[0]}` : "/customer/requests/new";

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <Link href="/customer/technicians" className="inline-flex items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden="true" />{" "}{t("Back to technicians")}
      </Link>

      <PageHeader
        media={<TechnicianAvatar tech={tech} size="lg" />}
        eyebrow={t("Technician")}
        title={tech.displayName}
        description={
          <div className="space-y-2">
            <p>
              {t("Based in {city}, {district}{value}", { city: tech.city, district: t(tech.district), value: tech.approvedAt ? t(" · on Handy Ceylon since {approvedAt}", { approvedAt: formatDate(tech.approvedAt, t.locale) }) : "" })}
            </p>
            <div className="flex flex-wrap gap-2">
              <VerifiedBadge />
              {tech.online ? (
                <span className="inline-flex items-center gap-1 rounded-sm bg-urgent-soft px-2.5 py-0.5 text-xs font-semibold text-urgent">
                  <Radio className="size-3.5" aria-hidden="true" />{" "}{t("Online now for urgent jobs")}
                </span>
              ) : null}
            </div>
          </div>
        }
        actions={
          <Button asChild size="lg">
            <Link href={requestHref}>{t("Request a service")}</Link>
          </Button>
        }
      >
        <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-foreground">
          <RatingSummary tech={tech} />
          <span>{t("{yearsOfExperience} years’ experience", { yearsOfExperience: tech.yearsOfExperience })}</span>
          <span>{tech.completedJobs > 0 ? t.n(tech.completedJobs, "{n} job completed on Handy Ceylon", "{n} jobs completed on Handy Ceylon") : t("No jobs completed on Handy Ceylon yet")}</span>
        </div>
      </PageHeader>
      <p className="text-sm text-muted-foreground">
        {t("Requests go to every verified technician who covers your service and district. Prices come in their offer or quotation, and nothing is booked until you accept one.")}
      </p>

      {tech.bio ? (
        <Panel title={t("About#technician")}>
          <p className="whitespace-pre-line text-sm text-foreground">{tech.bio}</p>
        </Panel>
      ) : null}

      <div className="grid gap-6 md:grid-cols-2">
        <Panel title={t("Services")}>
          <ul className="space-y-3 text-sm">
            {tech.categoryIds.map((c) => {
              const chosen = tech.servicesByCategory[c] ?? [];
              return (
                <li key={c}>
                  <p className="font-medium text-foreground">{t(categoryName(c))}</p>
                  <p className="text-muted-foreground">{chosen.length ? chosen.map((id) => t(serviceName(id))).join(", ") : t("All services in this category")}</p>
                </li>
              );
            })}
          </ul>
          {tech.skills.length ? (
            <p className="mt-4 text-sm text-muted-foreground">
              <span className="font-medium text-foreground">{t("Skills:")}</span> {tech.skills.join(", ")}
            </p>
          ) : null}
        </Panel>

        <Panel title={t("Service area")}>
          <p className="text-sm text-foreground">{tech.serviceDistricts.map((d) => t(d)).join(", ")}</p>
          {tech.travelRadiusKm ? (
            <p className="mt-2 text-sm text-muted-foreground">{t("Travels up to {travelRadiusKm} km from {city}.", { travelRadiusKm: tech.travelRadiusKm, city: tech.city })}</p>
          ) : null}
          <p className="mt-4 text-sm text-muted-foreground">
            <span className="font-medium text-foreground">{t("Usual working hours:")}</span> {scheduleSummary(tech, t)}
          </p>
          {tech.baseVisitFeeLkr !== null ? (
            <p className="mt-2 text-sm text-muted-foreground">
              <span className="font-medium text-foreground">{t("Usual visit fee:")}</span>{" "}{t("{baseVisitFee} — each offer states the actual fee.", { baseVisitFee: tech.baseVisitFeeLkr > 0 ? formatLkr(tech.baseVisitFeeLkr) : t("Free") })}
            </p>
          ) : null}
        </Panel>
      </div>

      {tech.qualifications || tech.certifications.length || tech.languages.length ? (
        <Panel title={t("Qualifications")}>
          <dl className="grid gap-4 text-sm sm:grid-cols-2">
            {tech.qualifications ? (
              <div>
                <dt className="font-medium text-foreground">{t("Training and qualifications")}</dt>
                <dd className="whitespace-pre-line text-muted-foreground">{tech.qualifications}</dd>
              </div>
            ) : null}
            {tech.certifications.length ? (
              <div>
                <dt className="font-medium text-foreground">{t("Certifications")}</dt>
                <dd>
                  <ul className="space-y-1 text-muted-foreground">
                    {tech.certifications.map((c, i) => (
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
            {tech.languages.length ? (
              <div>
                <dt className="font-medium text-foreground">{t("Languages")}</dt>
                <dd className="text-muted-foreground">{tech.languages.map((l) => t(languageLabels[l])).join(", ")}</dd>
              </div>
            ) : null}
          </dl>
          <p className="mt-4 text-xs text-muted-foreground">
            {t("Handy Ceylon checked this technician's identity documents before approving them. Qualifications are as the technician described them.")}
          </p>
        </Panel>
      ) : null}

      <Panel title={t("Reviews")} description={t("Only customers who completed a booking with this technician can leave a review.")}>
        {reviews === null ? (
          <SectionError>{t("We couldn't load reviews. Refresh the page to try again.")}</SectionError>
        ) : reviews.list.items.length === 0 && !page.after ? (
          <p className="text-sm text-muted-foreground">{t("No reviews yet.")}</p>
        ) : (
          <div className="space-y-6">
            <RatingBreakdown {...reviews.rating} />
            <ReviewList reviews={reviews.list.items} reported={reviews.reported} />
            <Pager basePath={`/customer/technicians/${tech.uid}`} params={query} page={page} result={reviews.list} noun={t("reviews")} />
          </div>
        )}
      </Panel>
    </div>
  );
}
