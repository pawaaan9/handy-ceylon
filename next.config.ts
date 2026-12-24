import type { NextConfig } from "next";

import { assertEmulatorSettings } from "./src/config/emulators";
import { imagePatterns, securityHeaders } from "./src/config/security-headers";

assertEmulatorSettings(process.env);

const nextConfig: NextConfig = {
  cacheComponents: true,
  // `npm run test:e2e` builds next to the real build instead of over it.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  experimental: {
    // Let `next dev` hand future security upgrades to a coding agent.
    agentUpgrade: "security",
  },
  headers: () =>
    securityHeaders({
      production: process.env.NODE_ENV === "production",
      emulators: process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATORS === "true",
      authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
    }),
  images: {
    // Category pictures live in Cloud Storage.
    remotePatterns: imagePatterns([process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET, process.env.FIREBASE_STORAGE_BUCKET]),
  },
  partialPrefetching: true,
  poweredByHeader: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
