import type { MetadataRoute } from "next";

import { routes } from "@/config/site";
import { siteUrl } from "@/config/site-url";

export default function robots(): MetadataRoute.Robots {
  const base = siteUrl();
  return {
    rules: { userAgent: "*", allow: ["/", routes.becomeATechnician], disallow: ["/api/", "/admin/", "/customer/", "/technician/"] },
    ...(base ? { sitemap: new URL("/sitemap.xml", base).href } : {}),
  };
}
