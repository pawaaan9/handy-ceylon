"use client";

import { useEffect } from "react";

const messages = [
  { lang: "si", title: "යම් දෝෂයක් සිදු විය", text: "මෙම පිටුව පෙන්වීමට නොහැකි විය. කරුණාකර නැවත උත්සාහ කරන්න.", again: "නැවත උත්සාහ කරන්න" },
  { lang: "ta", title: "ஏதோ தவறு நடந்துவிட்டது", text: "இந்தப் பக்கத்தைக் காட்ட முடியவில்லை. மீண்டும் முயலவும்.", again: "மீண்டும் முயல்க" },
  { lang: "en", title: "Something went wrong", text: "We couldn't load this page. Please try again.", again: "Try again" },
];

/**
 * Last resort, when even the page around the content fails. It replaces the
 * whole document, so it brings its own styles and depends on nothing else,
 * not even on knowing the language: it speaks all three.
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
          style={{ minHeight: "100dvh", display: "grid", placeContent: "center", justifyItems: "center", gap: 20, padding: 24, textAlign: "center" }}
        >
          {messages.map((m) => (
            <div key={m.lang} lang={m.lang}>
              <h1 style={{ margin: 0, fontSize: 22, lineHeight: 1.5 }}>{m.title}</h1>
              <p style={{ margin: "4px 0 0", maxWidth: 440, lineHeight: 1.7 }}>{m.text}</p>
            </div>
          ))}
          <button
            type="button"
            onClick={() => retry()}
            style={{ minHeight: 48, padding: "8px 24px", border: 0, borderRadius: 6, background: "#007a70", color: "#fff", font: "inherit", fontWeight: 600, lineHeight: 1.6, cursor: "pointer" }}
          >
            {messages.map((m, i) => (
              <span key={m.lang} lang={m.lang}>
                {i ? " · " : ""}
                {m.again}
              </span>
            ))}
          </button>
        </main>
      </body>
    </html>
  );
}
