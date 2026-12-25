import { Zap } from "lucide-react";
import type { Metadata } from "next";

import { BookingEntry } from "@/features/requests/components/booking-entry";
import { routes } from "@/config/site";
import { languageAlternates } from "@/i18n/metadata";
import { getT } from "@/i18n/server";
import { useT } from "#i18n";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Get Help Now"), alternates: languageAlternates(routes.getHelpNow, t.locale) };
}

export default function GetHelpNowPage() {
  const t = useT();
  return (
    <BookingEntry
      eyebrow={t("Get Help Now")}
      photo="electricianAtWork"
      title={t("Urgent help from a nearby technician")}
      description={t("Burst pipe, power trip or AC breakdown? Tell us what's wrong and where, and available technicians nearby can accept the job.")}
      options={[
        {
          mode: "urgent",
          icon: Zap,
          title: t("Get Help Now"),
          description: t("For emergencies and jobs that need fixing within a day or two."),
          bestFor: t("Breakdowns and leaks"),
          cta: t("Start an urgent request"),
        },
      ]}
      steps={[
        t("Describe the problem, add a photo if you can, and confirm your address."),
        t("A nearby verified technician accepts and comes as soon as possible."),
        t("They inspect and send a quotation. Work starts only when you approve it."),
      ]}
    />
  );
}
