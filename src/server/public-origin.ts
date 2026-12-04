/**
 * The origin written into /robots.txt, /sitemap.xml and /llms.txt (PRD-06 requirement 3, D-164). Those files need
 * absolute URLs, and the app cannot know its public host: `next start` builds request URLs from its bind address
 * (0.0.0.0 in the Docker image), not from the Host header, and behind the Cloudflare Worker the public host is another
 * one again. So it comes only from `CRAWLSPACE_PUBLIC_ORIGIN` (optional, not a secret), e.g.
 * `https://assess.labintelligence.co`. Unset or invalid: robots.txt has no Sitemap line, /sitemap.xml answers 404 and
 * llms.txt uses relative links (review M1, D-165).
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

export function publicOrigin(env: Record<string, string | undefined> = process.env): string | null {
  return parsePublicOrigin(env[PUBLIC_ORIGIN_ENV]);
}
