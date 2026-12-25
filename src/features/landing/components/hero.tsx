import {
  BadgeCheck,
  FileCheck2,
  FileText,
  LifeBuoy,
  Search,
  ShieldCheck,
  Wallet,
  Zap,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";

import { photos } from "@/assets/photos";
import { Container } from "@/components/layout/container";
import { Button } from "@/components/ui/button";
import { routes } from "@/config/site";
import { getCatalogue } from "@/features/catalogue/server/queries";
import { getT } from "@/i18n/server";
import { useT } from "#i18n";

const assurances = [
  { icon: BadgeCheck, title: "Verified technicians", text: "ID and skills reviewed" },
  { icon: ShieldCheck, title: "You approve the price", text: "No work before approval" },
  { icon: Wallet, title: "Clear LKR pricing", text: "Itemised quotations" },
  { icon: LifeBuoy, title: "Support when needed", text: "Disputes reviewed fairly" },
] as const;

/**
 * Fills the first screen of a laptop: search-led copy on the left, a photo
 * collage on the right and a trust bar along the bottom. On taller screens, such
 * as an upright tablet, it stops at 60rem instead of spreading out.
 */
export function Hero() {
  const t = useT();
  return (
    <section
      aria-labelledby="hero-title"
      className="relative -mt-[5rem] flex flex-col overflow-hidden border-b pt-[5rem] lg:min-h-[min(100svh,60rem)]"
    >
      <div aria-hidden="true" className="absolute inset-y-0 right-0 hidden w-[40%] bg-sand lg:block" />

      <Container className="relative grid flex-1 items-center gap-12 py-12 sm:py-16 lg:grid-cols-[1.15fr_1fr] lg:gap-14 lg:py-8">
        <div className="min-w-0">
          <p className="inline-flex items-center gap-2 rounded-md border bg-background py-1 pr-3 pl-1 text-xs font-medium sm:text-sm text-muted-foreground">
            <span className="shrink-0 rounded-sm bg-brand-soft px-2 py-0.5 text-xs font-semibold text-primary">{t("Sri Lanka")}</span>
            {t("Home services, booked with confidence")}
          </p>

          <h1
            id="hero-title"
            className="mt-5 text-4xl leading-[1.12] font-semibold text-foreground sm:text-5xl lg:text-4xl xl:text-[2.6rem]"
          >
            {t("Reliable Home Services,")}{" "}
            <span className="text-primary lg:block">{t("Right When You Need Them.")}</span>
          </h1>
          <p className="mt-4 max-w-xl text-base leading-relaxed text-muted-foreground">
            {t("Find trusted technicians across Sri Lanka, get quotations, and book home repairs with confidence.")}
          </p>

          <form
            action={routes.services}
            method="get"
            role="search"
            className="mt-7 flex max-w-xl items-center gap-2 rounded-lg border bg-card p-2 sm:max-lg:max-w-none focus-within:border-primary/50"
          >
            <label htmlFor="hero-search" className="sr-only">
              {t("What do you need help with?")}
            </label>
            <Search className="ml-2 size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <input
              id="hero-search"
              name="q"
              type="text"
              enterKeyHint="search"
              autoComplete="off"
              placeholder={t("What do you need help with? e.g. leaking tap")}
              className="h-11 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground"
            />
            <Button type="submit" size="lg" className="h-11 shrink-0 px-5">
              {t("Search")}
            </Button>
          </form>

          <Suspense fallback={<div className="mt-4 h-8" aria-hidden="true" />}>
            <PopularServices />
          </Suspense>

          <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:items-center">
            <Button asChild variant="urgent" size="xl" className="h-12 px-6">
              <Link href={routes.getHelpNow}>
                <Zap data-icon="inline-start" aria-hidden="true" />
                {t("Get Help Now")}
              </Link>
            </Button>
            <Button asChild variant="outline" size="xl" className="h-12 px-6">
              <Link href={routes.getAQuote}>
                <FileText data-icon="inline-start" aria-hidden="true" />
                {t("Get a Quote")}
              </Link>
            </Button>
          </div>
        </div>

        <figure className="relative mx-auto w-full max-w-xl sm:max-w-none">
          <div className="grid h-[26rem] grid-cols-[1.5fr_1fr] grid-rows-2 gap-3 sm:h-[min(32rem,85svh)] sm:gap-4 lg:h-[min(36rem,calc(100svh-17rem))]">
            <div className="relative row-span-2 overflow-hidden rounded-lg bg-muted">
              <Image
                src={photos.electricianAtWork.src}
                alt={t(photos.electricianAtWork.alt)}
                fill
                priority
                placeholder="blur"
                sizes="(min-width: 1024px) 30vw, 60vw"
                className="object-cover object-[45%_50%]"
              />
            </div>
            <div className="relative overflow-hidden rounded-lg bg-muted">
              <Image
                src={photos.plumberUnderSink.src}
                alt={t(photos.plumberUnderSink.alt)}
                fill
                priority
                placeholder="blur"
                sizes="(min-width: 1024px) 20vw, 40vw"
                className="object-cover"
              />
            </div>
            <div className="relative overflow-hidden rounded-lg bg-muted">
              <Image
                src={photos.cleanerUpholstery.src}
                alt={t(photos.cleanerUpholstery.alt)}
                fill
                priority
                placeholder="blur"
                sizes="(min-width: 1024px) 20vw, 40vw"
                className="object-cover object-[30%_50%]"
              />
            </div>
          </div>

          <div className="absolute top-6 -left-3 flex items-center gap-3 rounded-lg border bg-card p-3 pr-4 lg:-left-6">
            <span className="flex size-9 items-center justify-center rounded-md bg-urgent-soft text-urgent">
              <Zap className="size-[1.1rem]" aria-hidden="true" />
            </span>
            <span className="text-sm leading-tight">
              <span className="block font-semibold text-foreground">{t("Technician accepted")}</span>
              <span className="text-xs text-muted-foreground">{t("On the way to your home")}</span>
            </span>
          </div>

          <figcaption className="absolute bottom-6 -left-3 flex items-center gap-3 rounded-lg border bg-card p-3 pr-4 lg:-left-6">
            <span className="flex size-9 items-center justify-center rounded-md bg-brand-soft text-primary">
              <FileCheck2 className="size-[1.1rem]" aria-hidden="true" />
            </span>
            <span className="text-sm leading-tight">
              <span className="block font-semibold text-foreground">{t("Quotation ready")}</span>
              <span className="text-xs text-muted-foreground">{t("Approve before any work starts")}</span>
            </span>
          </figcaption>
        </figure>
      </Container>

      <div className="relative border-t bg-background">
        <Container>
          <ul className="grid grid-cols-2 gap-x-6 gap-y-5 py-6 max-sm:[&:lang(ta)]:grid-cols-1 lg:grid-cols-4">
            {assurances.map(({ icon: Icon, title, text }) => (
              <li key={title} className="flex items-center gap-3">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-md bg-brand-soft text-primary">
                  <Icon className="size-5" aria-hidden="true" />
                </span>
                <span className="text-sm leading-tight">
                  <span className="block font-semibold text-foreground">{t(title)}</span>
                  <span className="text-muted-foreground">{t(text)}</span>
                </span>
              </li>
            ))}
          </ul>
        </Container>
      </div>
    </section>
  );
}

/** Quick links to the first active categories (Firestore catalogue). */
async function PopularServices() {
  const t = await getT();
  const result = await getCatalogue();
  if (result.status !== "ok" || result.catalogue.categories.length === 0) return null;
  return (
    <div className="mt-4 flex flex-wrap items-center gap-2">
      <span className="mr-1 text-sm font-medium text-muted-foreground">{t("Popular:")}</span>
      {result.catalogue.categories.slice(0, 4).map((c) => (
        <Link
          key={c.id}
          href={`/services/${c.id}`}
          className="rounded-md border bg-background px-3 py-1 text-sm text-foreground transition-colors hover:border-primary/40 hover:text-primary"
        >
          {t(c.name)}
        </Link>
      ))}
    </div>
  );
}
