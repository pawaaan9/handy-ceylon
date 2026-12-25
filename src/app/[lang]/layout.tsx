import type { Metadata, Viewport } from "next";
import { Noto_Sans_Tamil, Noto_Serif_Sinhala, Sora } from "next/font/google";
import { notFound } from "next/navigation";

import { siteConfig } from "@/config/site";
import { siteUrl } from "@/config/site-url";
import { hasLocale, locales, localeTags } from "@/i18n/config";
import { LanguageProvider } from "@/i18n/language-provider";
import { getT } from "@/i18n/server";

import "../globals.css";

/** Sora (variable weight 100–800) for the whole UI, self-hosted by next/font. */
const sora = Sora({ variable: "--font-sora", subsets: ["latin"], display: "swap" });
/** Sora has no Sinhala or Tamil letters. Browsers only fetch these when a page has some. */
const sinhala = Noto_Serif_Sinhala({ variable: "--font-sinhala", subsets: ["sinhala"], display: "swap", preload: false });
const tamil = Noto_Sans_Tamil({ variable: "--font-tamil", subsets: ["tamil"], display: "swap", preload: false });

export const generateStaticParams = () => locales.map((lang) => ({ lang }));

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  const title = `${siteConfig.name} — ${t("Reliable home services in Sri Lanka")}`;
  const description = t(siteConfig.description);
  return {
    metadataBase: siteUrl(),
    title: { default: title, template: `%s · ${siteConfig.name}` },
    description,
    applicationName: siteConfig.name,
    openGraph: { type: "website", locale: localeTags[t.locale].replace("-", "_"), siteName: siteConfig.name, title, description },
  };
}

export const viewport: Viewport = {
  themeColor: "#ffffff",
};

export default async function RootLayout({ children, params }: LayoutProps<"/[lang]">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return (
    // globals.css enables smooth scrolling; this tells Next.js to pause it during route changes.
    <html
      lang={localeTags[lang]}
      data-scroll-behavior="smooth"
      className={`${sora.variable} ${sinhala.variable} ${tamil.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col">
        <LanguageProvider locale={lang}>{children}</LanguageProvider>
      </body>
    </html>
  );
}
