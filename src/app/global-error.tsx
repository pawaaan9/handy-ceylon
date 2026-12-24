"use client";

import { useEffect } from "react";

/**
 * Last resort, when even the page around the content fails. It replaces the
 * whole document, so it brings its own styles and depends on nothing else.
 */
export default function GlobalError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <html lang="en-LK">
      <body style={{ margin: 0, fontFamily: "system-ui, sans-serif", color: "#1f2a44", background: "#fdfdfe" }}>
        <title>Something went wrong · Handy Ceylon</title>
        <main
          role="alert"
          style={{ minHeight: "100dvh", display: "grid", placeContent: "center", justifyItems: "center", gap: 12, padding: 24, textAlign: "center" }}
        >
          <h1 style={{ margin: 0, fontSize: 24 }}>Something went wrong</h1>
          <p style={{ margin: 0, maxWidth: 420, lineHeight: 1.6 }}>We couldn&apos;t load this page. Please try again.</p>
          <button
            type="button"
            onClick={() => retry()}
            style={{ minHeight: 48, padding: "0 24px", border: 0, borderRadius: 10, background: "#007a70", color: "#fff", font: "inherit", fontWeight: 600, cursor: "pointer" }}
          >
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
