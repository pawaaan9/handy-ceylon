import { Camera, HardHat } from "lucide-react";
import type { Metadata } from "next";

import { BookingEntry } from "@/features/requests/components/booking-entry";
import { routes } from "@/config/site";
import { languageAlternates } from "@/i18n/metadata";
import { getT } from "@/i18n/server";
import { useT } from "#i18n";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Get a Quote"), alternates: languageAlternates(routes.getAQuote, t.locale) };
}

export default function GetAQuotePage() {
  const t = useT();
  return (
    <BookingEntry
      eyebrow={t("Get a Quote")}
      photo="plumberBathroom"
      title={t("Compare quotations before you book")}
      description={t("Planned work? Choose how you'd like to be quoted, describe the job once, and compare prices in LKR.")}
      options={[
        {
          mode: "quote_visit",
          icon: HardHat,
          title: t("Technician Visit"),
          description: t("Technicians offer an inspection fee. Choose one; they inspect and send a detailed quotation."),
          bestFor: t("Jobs that need to be seen in person"),
          cta: t("Request a visit"),
        },
        {
          mode: "quote_online",
          icon: Camera,
          title: t("Quote Online"),
          description: t("Share photos, videos and measurements. Compare remote quotations and pick the best."),
          bestFor: t("Clear jobs like painting or tiling"),
          cta: t("Get quotes online"),
        },
      ]}
      steps={[
        t("Describe the job, choose a preferred date and confirm your address."),
        t("Technicians who cover your district respond with fees or quotations."),
        t("Compare and choose. Nothing is booked until you accept."),
      ]}
    />
  );
}
