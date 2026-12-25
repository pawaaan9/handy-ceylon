import Link from "next/link";
import { Suspense } from "react";

import { routes, siteConfig } from "@/config/site";
import { getCatalogue } from "@/features/catalogue/server/queries";
import { useT } from "#i18n";

import { Container } from "./container";
import { Logo } from "./logo";

type FooterColumn = { title: string; links: { href: string; label: string }[] };

const staticColumns: FooterColumn[] = [
  {
    title: "Customers",
    links: [
      { href: routes.getHelpNow, label: "Get Help Now" },
      { href: routes.getAQuote, label: "Get a Quote" },
      { href: "/#how-it-works", label: "How it works" },
      { href: routes.login, label: "Log in" },
      { href: routes.signUp, label: "Create an account" },
    ],
  },
  {
    title: "Technicians",
    links: [
      { href: routes.becomeATechnician, label: "Become a technician" },
      { href: "/#why-handy-ceylon", label: "Verification standards" },
    ],
  },
  {
    title: "Legal",
    links: [
      { href: routes.terms, label: "Terms of Service" },
      { href: routes.privacy, label: "Privacy Policy" },
    ],
  },
];

async function ServicesColumn() {
  const catalogue = await getCatalogue();
  const categories = catalogue.status === "ok" ? catalogue.catalogue.categories.slice(0, 5) : [];
  return (
    <FooterColumnView
      column={{
        title: "Services",
        links: [
          ...categories.map((c) => ({ href: `/services/${c.id}`, label: c.name })),
          { href: routes.services, label: "All services" },
        ],
      }}
    />
  );
}

function FooterColumnView({ column }: { column: FooterColumn }) {
  const t = useT();
  return (
    <div>
      <h2 className="text-sm font-semibold text-white">{t(column.title)}</h2>
      <ul className="mt-4 space-y-3">
        {column.links.map((link) => (
          <li key={link.label}>
            <Link href={link.href} className="text-sm text-white/65 transition-colors hover:text-white">
              {t(link.label)}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

async function CopyrightYear() {
  "use cache";
  return <>{new Date().getFullYear()}</>;
}

export function SiteFooter() {
  const t = useT();
  return (
    <footer className="bg-navy text-navy-foreground">
      <Container className="grid gap-10 py-16 sm:grid-cols-2 md:grid-cols-[1.4fr_repeat(4,1fr)] md:max-lg:local:grid-cols-3">
        <div className="max-w-xs">
          <Logo inverted />
          <p className="mt-4 text-sm leading-relaxed text-white/65">
            {t(siteConfig.description)}
          </p>
        </div>
        <Suspense fallback={<FooterColumnView column={{ title: "Services", links: [{ href: routes.services, label: "All services" }] }} />}>
          <ServicesColumn />
        </Suspense>
        {staticColumns.map((column) => (
          <FooterColumnView key={column.title} column={column} />
        ))}
      </Container>
      <div className="border-t border-white/10">
        <Container className="flex flex-col gap-2 py-6 text-sm text-white/55 sm:flex-row sm:items-center sm:justify-between">
          <p>
            © <CopyrightYear /> {siteConfig.name}. {t("All rights reserved.")}
          </p>
          <p>{t("Serving homes across Sri Lanka · Prices in LKR")}</p>
        </Container>
      </div>
    </footer>
  );
}
