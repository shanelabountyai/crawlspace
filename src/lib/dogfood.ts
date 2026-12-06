/**
 * The files Crawlspace serves about itself (PRD-06 requirement 3): /robots.txt, /sitemap.xml and /llms.txt.
 * Pure text builders; the route handlers pass the public origin and the base path.
 *
 * PROPOSAL, SHANE EDITS: the robots.txt rules and the llms.txt wording below were drafted by Claude (D-163). Edit the
 * strings here; the routes, the e2e harness's dogfood copy and the tests all read them from this file.
 */

/** Paths a crawler has no reason to read: the API, the operator page and private report links (D-35, D-39). */
export const ROBOTS_DISALLOW = ["/api/", "/operator", "/scans/"] as const;

/** URL of a path on this deployment: origin + base path + path; relative (base path + path) when the origin is unknown. */
export function publicUrl(origin: string | null, basePath: string, path: string): string {
  return `${(origin ?? "").replace(/\/$/, "")}${basePath}${path}`;
}

/** robots.txt; the Sitemap line needs an absolute URL, so it is left out when the public origin is not set (D-164). */
export function robotsTxt(origin: string | null, basePath: string): string {
  return [
    "# Crawlspace by Lab Intelligence",
    "User-agent: *",
    "Allow: /",
    ...ROBOTS_DISALLOW.map((p) => `Disallow: ${basePath}${p}`),
    "",
    ...(origin ? [`Sitemap: ${publicUrl(origin, basePath, "/sitemap.xml")}`, ""] : []),
  ].join("\n");
}

export function llmsTxt(origin: string | null, basePath: string, example: { host: string } | null): string {
  const lines = [
    "# Crawlspace by Lab Intelligence",
    "",
    "> Crawlspace checks how well AI agents can read and act on a website. It reads up to 15 public pages, one a second, as CrawlspaceBot, and gives a score out of 100, a letter grade for each of six areas and a ranked list of fixes. Free, no account.",
    "",
    "It never submits forms, logs in or reads private addresses, and it obeys robots.txt.",
    "",
    "## Pages",
    "",
    `- [Scan a site](${publicUrl(origin, basePath, "/")}): paste a website address to start a scan.`,
  ];
  if (example) lines.push(`- [Example report](${publicUrl(origin, basePath, "/example")}): a saved scan of ${example.host}.`);
  lines.push("", "## About", "", "- [Lab Intelligence](https://labintelligence.co): the company that built Crawlspace.", "");
  return lines.join("\n");
}

const xmlEscape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function sitemapXml(origin: string, basePath: string, example: { fetchedAt: string } | null): string {
  const urls: { loc: string; lastmod?: string }[] = [{ loc: publicUrl(origin, basePath, "/") }];
  if (example) urls.push({ loc: publicUrl(origin, basePath, "/example"), lastmod: example.fetchedAt.slice(0, 10) });
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls.map((u) => `  <url><loc>${xmlEscape(u.loc)}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ""}</url>`),
    "</urlset>",
    "",
  ].join("\n");
}

/** Organization JSON-LD on every page (C1, C4 on Crawlspace's own scan; D-170). */
export const ORG_JSONLD = {
  "@context": "https://schema.org",
  "@type": "Organization",
  name: "Lab Intelligence",
  url: "https://labintelligence.co",
} as const;

/**
 * Home page OpenGraph tags (D2, D-170). og:url and og:image must be absolute, so they appear only when the public origin
 * is set (D-164); without it the check reads partial.
 */
export function homeOpenGraph(origin: string | null, basePath: string) {
  return {
    title: "Crawlspace: agent-readiness scanner",
    description: "How well can AI agents read and act on your site? A score out of 100 and a ranked fix list.",
    type: "website" as const,
    siteName: "Crawlspace by Lab Intelligence",
    ...(origin ? { url: publicUrl(origin, basePath, "/"), images: [publicUrl(origin, basePath, "/og.png")] } : {}),
  };
}
