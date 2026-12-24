/**
 * This site's public address (APP_PUBLIC_URL) for search engines and link
 * previews, or null. Pages are built ahead, so set it for the build too.
 */
export function siteUrl(): URL | null {
  try {
    return new URL(process.env.APP_PUBLIC_URL?.trim() ?? "");
  } catch {
    return null;
  }
}
