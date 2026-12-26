import { CloudOff, Layers } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { StatusMessage } from "@/components/feedback/status-message";
import { Container } from "@/components/layout/container";
import { PageHero } from "@/components/layout/page-hero";
import { CatalogueBrowser } from "@/features/catalogue/components/catalogue-browser";
import { getCatalogue } from "@/features/catalogue/server/queries";
import { routes } from "@/config/site";
import { languageAlternates } from "@/i18n/metadata";
import { getT } from "@/i18n/server";
import { useT } from "#i18n";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return {
    title: t("Services"),
    description: t("Browse home services available on Handy Ceylon across Sri Lanka."),
    alternates: languageAlternates(routes.services, t.locale),
  };
}

export default function ServicesPage() {
  const t = useT();
  return (
    <>
      <PageHero
        eyebrow={t("Services")}
        title={t("Find the right professional")}
        description={t("Search by problem or browse categories to see what verified technicians can help with.")}
        photo="plumberUnderSink"
      />
      <Container className="py-12 sm:py-16">
        <Suspense fallback={<BrowserSkeleton />}>
          <CatalogueSection />
        </Suspense>
      </Container>
    </>
  );
}

async function CatalogueSection() {
  const t = await getT();
  const result = await getCatalogue();
  if (result.status === "unavailable") {
    return (
      <StatusMessage
        icon={CloudOff}
        tone="error"
        title={t("Services are temporarily unavailable")}
        description={t("We couldn't load the service catalogue. Please refresh in a moment.")}
      />
    );
  }
  if (result.catalogue.categories.length === 0) {
    return (
      <StatusMessage
        icon={Layers}
        title={t("No services listed yet")}
        description={t("Our service catalogue is being prepared. Please check back soon.")}
      />
    );
  }
  // The browser reads ?q= and ?category= on the client, inside this boundary.
  return <CatalogueBrowser catalogue={result.catalogue} />;
}

function BrowserSkeleton() {
  const t = useT();
  return (
    <div role="status" aria-label={t("Loading services")} className="space-y-4">
      <div className="h-11 max-w-xl animate-pulse rounded-md bg-muted" />
      <div className="grid grid-cols-2 gap-2 min-[360px]:grid-cols-3 sm:grid-cols-[repeat(auto-fill,minmax(8rem,1fr))] sm:gap-2.5">
        {Array.from({ length: 18 }, (_, i) => (
          <div key={i} className="h-22 animate-pulse rounded-lg bg-muted" />
        ))}
      </div>
      {[0, 1, 2].map((i) => (
        <div key={i} className="h-32 animate-pulse rounded-lg bg-muted" />
      ))}
    </div>
  );
}
