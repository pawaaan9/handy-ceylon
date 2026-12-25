import { Users } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { PageHeader, PageSkeleton } from "@/components/app-shell/page-header";
import { EmptyState, Pager, SectionError } from "@/components/app-shell/states";
import { Button } from "@/components/ui/button";
import { requireRole } from "@/features/auth/server/dal";
import { getCatalogue } from "@/features/catalogue/server/queries";
import { DirectoryCard, DirectoryFilterForm, type CatalogueNames } from "@/features/technicians/components/directory-ui";
import { MAX_COMPARE, directoryContext, parseDirectoryFilters } from "@/features/technicians/directory";
import { listDirectory } from "@/features/technicians/server/directory";
import { parsePageRequest } from "@/lib/pagination";
import { getT } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Find technicians") };
}

export default function TechnicianDirectoryPage(props: PageProps<"/[lang]/customer/technicians">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ searchParams }: PageProps<"/[lang]/customer/technicians">) {
  const t = await getT();
  await requireRole(["customer"], { from: "/customer/technicians" });
  const params = await searchParams;
  const filters = parseDirectoryFilters(params);
  const page = parsePageRequest(params);
  const [catalogue, result] = await Promise.all([
    getCatalogue(),
    listDirectory(filters, page).catch((error) => {
      console.error("[directory] list failed", error);
      return null;
    }),
  ]);
  const categories = catalogue.status === "ok" ? catalogue.catalogue.categories : [];
  const services = catalogue.status === "ok" ? catalogue.catalogue.services : [];
  const names: CatalogueNames = {
    category: (id) => categories.find((c) => c.id === id)?.name ?? id,
    service: (id) => services.find((s) => s.id === id)?.name ?? id,
  };
  const filtered = Object.values(filters).some(Boolean);
  const context = directoryContext(filters);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        title={t("Find technicians")}
        description={t("Every technician here has had their identity and documents checked by Handy Ceylon. Ratings come only from customers who completed a booking.")}
      />
      <DirectoryFilterForm action="/customer/technicians" filters={filters} categories={categories} services={services} />

      {result === null ? (
        <SectionError>{t("We couldn't load technicians. Refresh the page to try again.")}</SectionError>
      ) : result.items.length === 0 ? (
        <>
          <EmptyState icon={Users} title={filtered ? t("No technicians match these filters") : t("No technicians listed yet")}>
            {result.partial ? (
              <p>{t("None in this part of the directory. Use “Keep looking” below to search further.")}</p>
            ) : filtered ? (
              <p>{t("Try a wider area, another date, or clear the availability filter.")}</p>
            ) : (
              <p>{t("Technicians appear here once Handy Ceylon has approved them.")}</p>
            )}
          </EmptyState>
          <Pager basePath="/customer/technicians" params={params} page={page} result={result} noun={t("technicians")} />
        </>
      ) : (
        <>
          <form method="get" action="/customer/technicians/compare" className="space-y-3">
            {context.map(([name, value]) => (
              <input key={name} type="hidden" name={name} value={value} />
            ))}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-sand/60 px-4 py-3 text-sm text-muted-foreground">
              <p>{t("Switch on up to {MAX_COMPARE} technicians to see them side by side.", { MAX_COMPARE })}</p>
              <Button type="submit" variant="outline" size="sm">
                {t("Compare selected")}
              </Button>
            </div>
            <ul className="space-y-3">
              {result.items.map((tech) => (
                <li key={tech.uid}>
                  <DirectoryCard tech={tech} names={names} filters={filters} compareName="id" />
                </li>
              ))}
            </ul>
          </form>
          <Pager basePath="/customer/technicians" params={params} page={page} result={result} noun={t("technicians")} />
        </>
      )}

      <p className="text-sm text-muted-foreground">
        {t.rich("To hire someone, <a>send a request</a>. Technicians who cover it reply with an offer or quotation that states the price; nothing is booked until you accept.", { a: (text) => <Link className="font-medium text-primary underline" href="/customer/requests/new">{text}</Link> })}
      </p>
    </div>
  );
}

