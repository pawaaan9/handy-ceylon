import type { Metadata, Viewport } from "next";
import { Sora } from "next/font/google";

import { siteConfig } from "@/config/site";
import { siteUrl } from "@/config/site-url";

import "./globals.css";

/** Sora (variable weight 100–800) for the whole UI, self-hosted by next/font. */
const sora = Sora({ variable: "--font-sora", subsets: ["latin"], display: "swap" });

export const metadata: Metadata = {
  metadataBase: siteUrl(),
  title: {
    default: `${siteConfig.name} — Reliable home services in Sri Lanka`,
    template: `%s · ${siteConfig.name}`,
  },
  description: siteConfig.description,
  applicationName: siteConfig.name,
  openGraph: {
    type: "website",
    locale: "en_LK",
    siteName: siteConfig.name,
    title: `${siteConfig.name} — Reliable home services in Sri Lanka`,
    description: siteConfig.description,
  },
};

export const viewport: Viewport = {
  themeColor: "#ffffff",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // globals.css enables smooth scrolling; this tells Next.js to pause it during route changes.
    <html lang="en-LK" data-scroll-behavior="smooth" className={`${sora.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">{children}</body>
    </html>
  );
}
