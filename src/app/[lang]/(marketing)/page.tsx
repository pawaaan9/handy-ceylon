import type { Metadata } from "next";

import { routes } from "@/config/site";
import { BookingOptions } from "@/features/landing/components/booking-options";
import { FinalCta } from "@/features/landing/components/final-cta";
import { Hero } from "@/features/landing/components/hero";
import { HowItWorks } from "@/features/landing/components/how-it-works";
import { ServiceCategories } from "@/features/landing/components/service-categories";
import { TrustSection } from "@/features/landing/components/trust-section";
import { languageAlternates } from "@/i18n/metadata";
import { getLocale } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  return { alternates: languageAlternates(routes.home, await getLocale()) };
}

export default function HomePage() {
  return (
    <>
      <Hero />
      <ServiceCategories />
      <BookingOptions />
      <HowItWorks />
      <TrustSection />
      <FinalCta />
    </>
  );
}
