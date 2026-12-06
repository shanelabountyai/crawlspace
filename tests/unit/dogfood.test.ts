import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { homeOpenGraph, llmsTxt, robotsTxt, sitemapXml } from "@/lib/dogfood";
import { fixtureSnapshot } from "@/lib/fixtures";
import { isAllowed, parseRobots } from "@/lib/robots";
import { scanSnapshot } from "@/lib/scan";
import { INJECT_KEY } from "@/server/crawl-options";
import { exampleDir, EXAMPLE_NAME, exampleOrNull, loadExample } from "@/server/example";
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

describe("public origin (D-164; review M1, D-165)", () => {
  it("comes only from CRAWLSPACE_PUBLIC_ORIGIN, a bare http(s) origin; never from the request", () => {
    expect(parsePublicOrigin("https://assess.example.test")).toBe("https://assess.example.test");
    expect(parsePublicOrigin("https://assess.example.test/")).toBe("https://assess.example.test");
    for (const bad of ["", "ftp://x.test", "https://x.test/path", "https://u:p@x.test", "https://x.test/?q", "not a url"]) expect(parsePublicOrigin(bad), bad).toBeNull();
    expect(publicOrigin({})).toBeNull();
    expect(publicOrigin({ CRAWLSPACE_PUBLIC_ORIGIN: "https://assess.example.test" })).toBe("https://assess.example.test");
    expect(publicOrigin({ CRAWLSPACE_PUBLIC_ORIGIN: "https://x.test/evil" })).toBeNull();
  });

  it("unset: robots.txt has no Sitemap line, llms.txt links are relative, /sitemap.xml answers 404", async () => {
    const r = robotsTxt(null, "/bp");
    expect(r).not.toContain("Sitemap:");
    expect(r).toContain("Disallow: /bp/api/");
    const l = llmsTxt(null, "/bp", { host: "site.test" });
    expect(l).toContain("[Scan a site](/bp/)");
    expect(l).toContain("[Example report](/bp/example)");
    expect(l).not.toMatch(/0\.0\.0\.0|127\.0\.0\.1/);
    const saved = process.env.CRAWLSPACE_PUBLIC_ORIGIN;
    delete process.env.CRAWLSPACE_PUBLIC_ORIGIN;
    try {
      const { GET } = await import("@/app/sitemap.xml/route");
      expect((await GET()).status).toBe(404);
      process.env.CRAWLSPACE_PUBLIC_ORIGIN = "https://assess.example.test";
      const ok = await GET();
      expect(ok.status).toBe(200);
      expect(await ok.text()).toContain("<loc>https://assess.example.test/</loc>");
    } finally {
      if (saved === undefined) delete process.env.CRAWLSPACE_PUBLIC_ORIGIN;
      else process.env.CRAWLSPACE_PUBLIC_ORIGIN = saved;
    }
  });
});

// PRD-06 requirements 4 and 5; Shane 2026-12-03: a static file in examples/, never a database row.
describe("the example report", () => {
  const g = globalThis as Record<symbol, unknown>;
  afterEach(() => {
    delete g[INJECT_KEY];
  });

  it("lives in examples/eventoolkit-labintelligence-co by default", () => {
    expect(EXAMPLE_NAME).toBe("eventoolkit-labintelligence-co");
    expect(exampleDir()).toBe(join(process.cwd(), "examples", "eventoolkit-labintelligence-co"));
  });

  it("is null when the folder has no saved scan", async () => {
    g[INJECT_KEY] = { exampleDir: join(process.cwd(), "examples", "no-such-example") };
    expect(await loadExample()).toBeNull();
  });

  it("is scored from the saved files by the same engine as a scan, with template fixes", async () => {
    const dir = join(process.cwd(), "fixtures", "sites", "walled-shop");
    g[INJECT_KEY] = { exampleDir: dir };
    const ex = (await loadExample())!;
    const card = scanSnapshot(fixtureSnapshot("walled-shop"));
    expect(ex.report.scorecard).toEqual(card);
    expect(ex.report.overall).toBe(card.overall);
    expect(ex.report.fixList.source).toBe("template");
    expect(ex.host).toBe(new URL(card.url).host);
    expect(ex.fetchedAt).toBe(card.fetchedAt);
  });

  it("reads files only: no database, no crawl, no network in the example's code (D-161, D-165)", () => {
    for (const f of ["src/lib/example.ts", "src/server/example.ts", "src/app/example/page.tsx"]) {
      const src = readFileSync(join(process.cwd(), f), "utf8");
      expect(src, f).not.toMatch(/^import\s+(?!type)[^;]*from\s+["']@\/server\/(db|store|scan-service)["']/m);
      expect(src, f).not.toMatch(/\b(crawlSite|scanUrl|getScanService|getDb)\s*\(|\bfetch\s*\(/);
      expect(src, f).not.toMatch(/from\s+["'](node:)?(http|https|net|dns)["']|from\s+["'](undici|playwright)["']/);
    }
  });

  it("a malformed example folder fails /example but is treated as no example by the home page, sitemap and llms.txt", async () => {
    const dir = mkdtempSync(join(tmpdir(), "cs-example-"));
    writeFileSync(join(dir, "snapshot.json"), "{ not json");
    g[INJECT_KEY] = { exampleDir: dir };
    await expect(loadExample()).rejects.toThrow();
    const errors: string[] = [];
    const orig = console.error;
    console.error = (m: string) => void errors.push(m);
    try {
      expect(await exampleOrNull()).toBeNull();
    } finally {
      console.error = orig;
    }
    expect(errors.join(" ")).toContain("could not be read");
  });
});

describe("home OpenGraph (D-170)", () => {
  it("absolute og:url and og:image under the base path with an origin; neither without one", () => {
    const og = homeOpenGraph("https://example.test", "/agent-readiness");
    expect(og.url).toBe("https://example.test/agent-readiness/");
    expect(og.images).toEqual(["https://example.test/agent-readiness/og.png"]);
    const bare = homeOpenGraph(null, "");
    expect(bare).not.toHaveProperty("url");
    expect(bare).not.toHaveProperty("images");
    expect(bare.title).toBeTruthy();
  });
});
