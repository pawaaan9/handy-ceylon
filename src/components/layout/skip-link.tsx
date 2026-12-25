import { useT } from "#i18n";

/** First stop for keyboard users: past the menus, straight to the page. */
export function SkipLink() {
  const t = useT();
  return (
    <a
      href="#main"
      className="sr-only z-50 rounded-md bg-background px-4 py-2 focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
    >
      {t("Skip to content")}
    </a>
  );
}
