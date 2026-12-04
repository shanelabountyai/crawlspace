import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { llmsTxt, robotsTxt, sitemapXml } from "@/lib/dogfood";
import { fixtureSnapshot } from "@/lib/fixtures";
import { isAllowed, parseRobots } from "@/lib/robots";
import { scanSnapshot } from "@/lib/scan";
import { INJECT_KEY } from "@/server/crawl-options";
import { exampleDir, EXAMPLE_NAME, loadExample } from "@/server/example";
import { parsePublicOrigin, publicOrigin } from "@/server/public-origin";

// PRD-06 requirement 3: what Crawlspace serves about itself (text: proposal, Shane edits).
const robotsAllows = (body: string, path: string) => isAllowed(parseRobots(body), "CrawlspaceBot", path).allowed;

describe("robots.txt, sitemap.xml and llms.txt", () => {
  it("robots allows the site, keeps private paths out and names the sitemap, under the base path too", () => {
    for (const bp of ["", "/agent-readiness"]) {
      const r = robotsTxt("https://example.test", bp);
      expect(r).toContain(`Sitemap: https://example.test${bp}/sitemap.xml`);
      expect(robotsAllows(r, `${bp}/`)).toBe(true);
      expect(robotsAllows(r, `${bp}/example`)).toBe(true);
      for (const p of ["/api/scans", "/operator", "/scans/AAAAAAAAAAAAAAAA"]) expect(robotsAllows(r, `${bp}${p}`), p).toBe(false);
    }
  });

  it("llms.txt starts with an H1 and has links; the example line only when an example exists", () => {
    const withEx = llmsTxt("https://example.test", "", { host: "site.test" });
    expect(withEx.split("\n")[0]).toMatch(/^# \S/);
    expect(withEx).toContain("[Example report](https://example.test/example): a saved scan of site.test.");
    expect(llmsTxt("https://example.test", "", null)).not.toContain("Example report");
  });

  it("the sitemap lists the home page and the example with the scan's date", () => {
    const x = sitemapXml("https://example.test", "/bp", { fetchedAt: "2026-12-04T10:00:00.000Z" });
    expect(x).toContain("<loc>https://example.test/bp/</loc>");
    expect(x).toContain("<loc>https://example.test/bp/example</loc><lastmod>2026-12-04</lastmod>");
    expect(sitemapXml("https://example.test", "", null)).not.toContain("/example</loc>");
  });
});

describe("public origin (D-164)", () => {
  it("uses CRAWLSPACE_PUBLIC_ORIGIN when it is a bare http(s) origin, else the request's origin", () => {
    expect(parsePublicOrigin("https://assess.example.test")).toBe("https://assess.example.test");
    expect(parsePublicOrigin("https://assess.example.test/")).toBe("https://assess.example.test");
    for (const bad of ["", "ftp://x.test", "https://x.test/path", "https://u:p@x.test", "https://x.test/?q", "not a url"]) expect(parsePublicOrigin(bad), bad).toBeNull();
    expect(publicOrigin("http://127.0.0.1:7901/robots.txt", {})).toBe("http://127.0.0.1:7901");
    expect(publicOrigin("http://127.0.0.1:7901/robots.txt", { CRAWLSPACE_PUBLIC_ORIGIN: "https://assess.example.test" })).toBe("https://assess.example.test");
    expect(publicOrigin("http://127.0.0.1:7901/robots.txt", { CRAWLSPACE_PUBLIC_ORIGIN: "https://x.test/evil" })).toBe("http://127.0.0.1:7901");
  });
});

// PRD-06 requirements 4 and 5; Shane 2026-12-03: a static file in examples/, never a database row.
describe("the example report", () => {
  const g = globalThis as Record<symbol, unknown>;
  afterEach(() => {
    delete g[INJECT_KEY];
  });

  it("lives in examples/labintelligence-co by default", () => {
    expect(EXAMPLE_NAME).toBe("labintelligence-co");
    expect(exampleDir()).toBe(join(process.cwd(), "examples", "labintelligence-co"));
  });

  it("is null when the folder has no saved scan", async () => {
    g[INJECT_KEY] = { exampleDir: join(process.cwd(), "examples", "no-such-example") };
    expect(await loadExample()).toBeNull();
  });

  it("is scored from the saved files by the same engine as a scan, with template fixes, and reads no database", async () => {
    const dir = join(process.cwd(), "fixtures", "sites", "walled-shop");
    g[INJECT_KEY] = { exampleDir: dir };
    const ex = (await loadExample())!;
    const card = scanSnapshot(fixtureSnapshot("walled-shop"));
    expect(ex.report.scorecard).toEqual(card);
    expect(ex.report.overall).toBe(card.overall);
    expect(ex.report.fixList.source).toBe("template");
    expect(ex.host).toBe(new URL(card.url).host);
    expect(ex.fetchedAt).toBe(card.fetchedAt);
    expect(process.env.DATABASE_FILE ?? "").not.toContain("example");
  });
});
