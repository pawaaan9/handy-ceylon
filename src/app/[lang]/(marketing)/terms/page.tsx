import type { Metadata } from "next";

import { LegalPlaceholder } from "@/components/layout/legal-placeholder";
import { routes } from "@/config/site";
import { languageAlternates } from "@/i18n/metadata";
import { getT } from "@/i18n/server";
import { useT } from "#i18n";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Terms of Service"), alternates: languageAlternates(routes.terms, t.locale) };
}

export default function TermsPage() {
  const t = useT();
  return (
    <LegalPlaceholder
      title={t("Terms of Service")}
      points={[
        t("Handy Ceylon connects customers with independent technicians; technicians carry out the work."),
        t("Repair work starts only after the customer approves the technician's quotation."),
        t("Prices are shown in Sri Lankan rupees (LKR)."),
        t("Accounts may be suspended for fraud, abuse or repeated policy violations."),
      ]}
    />
  );
}
