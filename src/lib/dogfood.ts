/**
 * The files Crawlspace serves about itself (PRD-06 requirement 3): /robots.txt, /sitemap.xml and /llms.txt.
 * Pure text builders; the route handlers pass the public origin and the base path.
 *
 * PROPOSAL, SHANE EDITS: the robots.txt rules and the llms.txt wording below were drafted by Claude (D-163). Edit the
 * strings here; the routes, the e2e harness's dogfood copy and the tests all read them from this file.
 */

/** Paths a crawler has no reason to read: the API, the operator page and private report links (D-35, D-39). */
export const ROBOTS_DISALLOW = ["/api/", "/operator", "/scans/"] as const;

/** Absolute URL of a path on this deployment: origin + base path + path ("/" stays "/" after the base path). */
export function publicUrl(origin: string, basePath: string, path: string): string {
  return `${origin.replace(/\/$/, "")}${basePath}${path}`;
}

export function robotsTxt(origin: string, basePath: string): string {
  return [
    "# Crawlspace by Lab Intelligence",
    "User-agent: *",
    "Allow: /",
    ...ROBOTS_DISALLOW.map((p) => `Disallow: ${basePath}${p}`),
    "",
    `Sitemap: ${publicUrl(origin, basePath, "/sitemap.xml")}`,
    "",
  ].join("\n");
}

export function llmsTxt(origin: string, basePath: string, example: { host: string } | null): string {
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
