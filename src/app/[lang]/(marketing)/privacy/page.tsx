import type { Metadata } from "next";

import { LegalPlaceholder } from "@/components/layout/legal-placeholder";
import { routes } from "@/config/site";
import { languageAlternates } from "@/i18n/metadata";
import { getT } from "@/i18n/server";
import { useT } from "#i18n";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Privacy Policy"), alternates: languageAlternates(routes.privacy, t.locale) };
}

export default function PrivacyPage() {
  const t = useT();
  return (
    <LegalPlaceholder
      title={t("Privacy Policy")}
      points={[
        t("We collect your name, email, mobile number and service addresses to provide bookings."),
        t("Your exact address is shared with a technician only after you confirm a booking."),
        t("Technician verification documents are visible only to Handy Ceylon administrators."),
        t("Passwords are handled by Firebase Authentication and are never stored by Handy Ceylon."),
      ]}
    />
  );
}
