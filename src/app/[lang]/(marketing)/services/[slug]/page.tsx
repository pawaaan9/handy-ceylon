import { ArrowLeft, FileText, Zap } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { Container } from "@/components/layout/container";
import { PageHero } from "@/components/layout/page-hero";
import { Button } from "@/components/ui/button";
import { routes } from "@/config/site";
import { CategoryMedia } from "@/features/catalogue/components/category-media";
import { getCatalogue } from "@/features/catalogue/server/queries";
import type { ServiceView } from "@/features/catalogue/types";
import { languageAlternates } from "@/i18n/metadata";
import { getT } from "@/i18n/server";
import { useT } from "#i18n";

export async function generateMetadata({ params }: PageProps<"/[lang]/services/[slug]">): Promise<Metadata> {
  const [{ slug }, result, t] = await Promise.all([params, getCatalogue(), getT()]);
  const category = result.status === "ok" ? result.catalogue.categories.find((c) => c.id === slug) : undefined;
  return category
    ? {
        title: t("{category} services", { category: t(category.name) }),
        description: t(category.description),
        alternates: languageAlternates(`${routes.services}/${category.id}`, t.locale),
      }
    : { title: t("Service") };
}

export default function CategoryPage(props: PageProps<"/[lang]/services/[slug]">) {
  return (
    <Suspense fallback={<CategorySkeleton />}>
      <CategoryContent {...props} />
    </Suspense>
  );
}

async function CategoryContent({ params }: PageProps<"/[lang]/services/[slug]">) {
  const t = await getT();
  const { slug } = await params;
  const result = await getCatalogue();
  if (result.status === "unavailable")
    throw new Error("Service catalogue unavailable");
  // Inactive or unknown categories are not in the active catalogue → 404.
  const category = result.catalogue.categories.find((c) => c.id === slug);
  if (!category) notFound();

  const services = result.catalogue.services.filter(
    (s) => s.categoryId === category.id,
  );
  const groups: { id: string; name: string; services: ServiceView[] }[] = [
    ...category.subcategories.map((sub) => ({
      id: sub.id,
      name: t(sub.name),
      services: services.filter((s) => s.subcategoryId === sub.id),
    })),
    {
      id: "other",
      name: category.subcategories.length ? t("Other services") : t("Services"),
      services: services.filter((s) => !s.subcategoryId),
    },
  ].filter((g) => g.services.length > 0);

  return (
    <>
      <PageHero
        eyebrow={
          <Link
            href={routes.services}
            className="inline-flex items-center gap-1 hover:underline"
          >
            <ArrowLeft className="size-3.5" aria-hidden="true" />
            {t("All services")}
          </Link>
        }
        title={
          <span className="flex items-center gap-4">
            <CategoryMedia
              category={category}
              size="lg"
              index={result.catalogue.categories.findIndex(
                (c) => c.id === category.id,
              )}
              className="ring-4 ring-white/10"
            />
            {t(category.name)}
          </span>
        }
        description={t(category.description)}
      />
      <Container className="py-12 sm:py-16">
        <div className="grid gap-8 lg:grid-cols-[1fr_20rem]">
          <div className="space-y-8">
            {groups.length === 0 ? (
              <p className="rounded-lg border border-dashed bg-card px-6 py-10 text-center text-muted-foreground">
                {t("Services for this category are being added. You can still request a quote below.")}
              </p>
            ) : (
              groups.map((group) => (
                <section key={group.id} aria-labelledby={`group-${group.id}`}>
                  <h2
                    id={`group-${group.id}`}
                    className="text-lg font-semibold text-foreground"
                  >
                    {group.name}
                  </h2>
                  <ul className="mt-3 divide-y overflow-hidden rounded-lg border bg-card">
                    {group.services.map((s) => (
                      <li key={s.id} className="px-5 py-4">
                        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                          <div>
                            <h3 className="font-medium text-foreground">
                              {t(s.name)}
                            </h3>
                            <p className="mt-0.5 text-sm text-muted-foreground">
                              {t(s.description)}
                            </p>
                            {s.requirements.length > 0 ? (
                              <p className="mt-1.5 text-sm text-muted-foreground">
                                <span className="font-medium text-foreground">{t("Have ready:")}</span> {s.requirements.map((need) => t(need)).join("; ")}
                              </p>
                            ) : null}
                          </div>
                          <Link
                            href={`${routes.newRequest}?service=${s.id}`}
                            className="shrink-0 text-sm font-medium text-primary hover:underline"
                            aria-label={t("Request {name}", { name: t(s.name) })}
                          >
                            {t("Request")}
                          </Link>
                        </div>
                      </li>
                    ))}
                  </ul>
                </section>
              ))
            )}
          </div>

          <aside className="h-fit rounded-lg border bg-card p-6 lg:sticky lg:top-24">
            <h2 className="font-semibold text-foreground">
              {t("Need {name} help?", { name: t.locale === "en" ? category.name.toLowerCase() : t(category.name) })}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {t("Choose how you'd like to book. Prices are agreed in LKR before any work starts.")}
            </p>
            <div className="mt-4 flex flex-col gap-2">
              <Button asChild variant="urgent" size="xl">
                <Link href={`${routes.newRequest}?mode=urgent&category=${category.id}`}>
                  <Zap data-icon="inline-start" aria-hidden="true" />
                  {t("Get Help Now")}
                </Link>
              </Button>
              <Button asChild size="xl">
                <Link href={`${routes.newRequest}?category=${category.id}`}>
                  <FileText data-icon="inline-start" aria-hidden="true" />
                  {t("Get a Quote")}
                </Link>
              </Button>
            </div>
          </aside>
        </div>
      </Container>
    </>
  );
}

function CategorySkeleton() {
  const t = useT();
  return (
    <Container className="py-12 sm:py-16" role="status" aria-label={t("Loading")}>
      <div className="h-8 w-32 animate-pulse rounded-sm bg-muted" />
      <div className="mt-6 flex gap-5">
        <div className="size-16 animate-pulse rounded-lg bg-muted" />
        <div className="flex-1 space-y-3">
          <div className="h-9 w-64 animate-pulse rounded-sm bg-muted" />
          <div className="h-5 w-96 max-w-full animate-pulse rounded-sm bg-muted" />
        </div>
      </div>
      <div className="mt-10 h-64 animate-pulse rounded-lg bg-muted" />
    </Container>
  );
}
