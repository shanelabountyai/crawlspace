/**
 * The origin written into /robots.txt, /sitemap.xml and /llms.txt (PRD-06 requirement 3, D-164). Those files need
 * absolute URLs. `CRAWLSPACE_PUBLIC_ORIGIN` (optional, not a secret), e.g. `https://assess.labintelligence.co`, names the
 * public host when the app sits behind the Cloudflare Worker; unset, the request's own origin is used (on Render that is
 * the onrender.com host). X-Forwarded-Host is not trusted for this.
 */
export const PUBLIC_ORIGIN_ENV = "CRAWLSPACE_PUBLIC_ORIGIN";

/** An http(s) origin with no path, query or credentials, or null. */
export function parsePublicOrigin(raw: string | undefined | null): string | null {
  const v = (raw ?? "").trim();
  if (!v) return null;
  try {
    const u = new URL(v);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    if (u.username || u.password || u.search || u.hash || (u.pathname !== "/" && u.pathname !== "")) return null;
    return u.origin;
  } catch {
    return null;
  }
}

export function publicOrigin(requestUrl: string, env: Record<string, string | undefined> = process.env): string {
  return parsePublicOrigin(env[PUBLIC_ORIGIN_ENV]) ?? new URL(requestUrl).origin;
}
