import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CrawlRefused, crawlSite } from "@/lib/crawl";
import { fixtureAgents, fixtureExpected } from "@/lib/fixtures";
import { scanSnapshot } from "@/lib/scan";
import { loadSnapshotFromDir, writeSnapshotToDir } from "@/lib/snapshot";
import { fixtureRoutes, SiteServer, testGuard } from "../helpers/site-server";

// PRD-07 (D-167, D-168): a root that answers 404 or 410 makes the entered path the home page; anything else is as before.
describe("path-scoped scans", () => {
  let srv: SiteServer;
  const opts = { guard: testGuard, render: false } as const;
  const paths = (host: string) => srv.hits.filter((h) => h.host === host).map((h) => h.path);
  const page = (title: string, links = "") => ({ body: `<!doctype html><html><head><title>${title}</title></head><body><h1>${title}</h1>${links}</body></html>` });
  const refusal = (p: Promise<unknown>) => p.then(() => null, (e: unknown) => e);

  beforeAll(async () => {
    srv = await new SiteServer().start();
  });
  afterAll(async () => {
    await srv.stop();
  });

  it("subpath-app: /app scores /app/ as home, reads the scope's sitemap and llms.txt, and scores like its fixture", async () => {
    const base = srv.site("subpathapp.test", { ...fixtureRoutes("subpath-app", `http://subpathapp.test:${srv.port}`), "/app": { status: 301, headers: { location: "/app/" } } });
    const { snapshot, report } = await crawlSite(`${base}/app`, { guard: testGuard });
    expect(paths("subpathapp.test")).toEqual(["/robots.txt", "/", "/app", "/app/", "/app/sitemap.xml", "/app/llms.txt"]);
    expect(snapshot.url).toBe(`${base}/app/`);
    expect(snapshot.scope).toBe("/app/");
    expect(report.scope).toEqual({ path: "/app/", rootStatus: 404 });
    expect([snapshot.sitemap?.url, snapshot.llms?.url]).toEqual([`${base}/app/sitemap.xml`, `${base}/app/llms.txt`]);

    const expected = fixtureExpected("subpath-app");
    const card = scanSnapshot(snapshot, { agents: fixtureAgents() });
    expect(Object.fromEntries(card.checks.map((c) => [c.id, c.status]))).toEqual(expected.checks);
    expect(card.overall).toBe(expected.overall);

    // CS-01: a saved scan keeps its scope and where its files came from, so it re-scores the same way
    const dir = mkdtempSync(join(tmpdir(), "cs-scope-"));
    writeSnapshotToDir(snapshot, dir);
    const back = loadSnapshotFromDir(dir);
    expect(back).toEqual(snapshot);
    expect(scanSnapshot(back, { agents: fixtureAgents() })).toEqual(card);
  }, 120_000);

  it("410 at the root: the path is used as entered, query dropped, with a trailing slash for the scope", async () => {
    const base = srv.site("gone-root.test", { "/": { status: 410, ...page("Gone") }, "/tool/pricing": page("Pricing") });
    const { snapshot, report } = await crawlSite(`${base}/tool/pricing?ref=ad#plans`, opts);
    expect(snapshot.url).toBe(`${base}/tool/pricing`);
    expect(snapshot.scope).toBe("/tool/pricing/");
    expect(report.scope).toEqual({ path: "/tool/pricing/", rootStatus: 410 });
    expect(paths("gone-root.test").some((p) => p.includes("?"))).toBe(false);
  }, 30_000);

  it("a 200 root is scored whatever path was entered (UX-1): no scope, and the path is never requested", async () => {
    const base = srv.site("ok-root.test", { "/": page("Home"), "/app": page("App") });
    const { snapshot, report } = await crawlSite(`${base}/app`, opts);
    expect(snapshot.url).toBe(`${base}/`);
    expect(snapshot.scope).toBe("/");
    expect(report.scope).toBeUndefined();
    expect(paths("ok-root.test")).not.toContain("/app");
  }, 30_000);

  it.each([500, 403])("a %i root is not a reason to try the path: behaves as before", async (status) => {
    const host = `root-${status}.test`;
    const base = srv.site(host, { "/": { status, ...page("Root") }, "/app": page("App") });
    const e = await refusal(crawlSite(`${base}/app`, opts));
    if (status === 500) expect((e as CrawlRefused).message).toBe(`the home page ${base}/ answered HTTP 500; not scanning`);
    else expect(e).toBeNull(); // a wall status is scored at the root as an A4 finding (D-15)
    expect(paths(host)).not.toContain("/app");
  }, 30_000);

  it("root 404 and path 404: stops with the root's answer, as before", async () => {
    const base = srv.site("all-404.test", {});
    const e = await refusal(crawlSite(`${base}/nope`, opts));
    expect(e).toBeInstanceOf(CrawlRefused);
    expect((e as CrawlRefused).message).toBe(`the home page ${base}/ answered HTTP 404; not scanning`);
    expect(paths("all-404.test")).toEqual(["/robots.txt", "/", "/nope"]);
  }, 30_000);

  it("the path's page may redirect on the same host only: off-host stops, and the other host gets no request", async () => {
    const elsewhere = srv.site("elsewhere.test", { "/": page("Elsewhere") });
    const base = srv.site("hop-off.test", { "/app": { status: 302, headers: { location: `${elsewhere}/` } } });
    const e = await refusal(crawlSite(`${base}/app`, opts));
    expect((e as CrawlRefused).message).toBe(`the home page ${base}/ answered HTTP 404; not scanning`);
    expect(paths("elsewhere.test")).toEqual([]);

    const moved = srv.site("hop-on.test", { "/old": { status: 301, headers: { location: "/new/" } }, "/new/": page("New") });
    const { snapshot } = await crawlSite(`${moved}/old`, opts);
    expect([snapshot.url, snapshot.scope]).toEqual([`${moved}/new/`, "/new/"]);
  }, 30_000);

  it("robots.txt still decides before the path is requested", async () => {
    const base = srv.site("closed-app.test", { "/robots.txt": { type: "text/plain", body: "User-agent: *\nDisallow: /app\n" }, "/app": page("App") });
    const e = await refusal(crawlSite(`${base}/app`, opts));
    expect((e as CrawlRefused).message).toMatch(/^robots\.txt disallows CrawlspaceBot from \/app/);
    expect(paths("closed-app.test")).toEqual(["/robots.txt", "/"]);
  }, 30_000);

  it("links, sitemap URLs and the cart come only from inside the scope", async () => {
    const links = '<a href="/shop/products/a">a</a> <a href="/products/b">b</a> <a href="/cart">Cart</a>';
    const base = srv.site("scoped-shop.test", {
      "/shop/": page("Shop", links),
      "/shop/products/a": page("A"),
      "/shop/products/d": page("D"),
      "/products/b": page("B"),
      "/products/c": page("C"),
      "/sitemap.xml": { type: "application/xml", body: "<urlset><url><loc>/products/c</loc></url><url><loc>/shop/products/d</loc></url></urlset>".replace(/<loc>\//g, `<loc>http://scoped-shop.test:${srv.port}/`) },
    });
    const { snapshot, report } = await crawlSite(`${base}/shop/`, opts);
    expect(snapshot.pages.map((p) => new URL(p.url).pathname)).toEqual(["/shop/", "/shop/products/a", "/shop/products/d"]);
    expect(snapshot.sitemap?.url).toBe(`${base}/sitemap.xml`); // the scope's sitemap.xml answered 404, so the root's is used
    expect(report.skipped).toContainEqual({ url: `${base}/cart`, reason: "outside the scanned path /shop/" });
    expect(paths("scoped-shop.test")).not.toContain("/products/b");
  }, 30_000);

  it("the robots.txt sitemap pointer comes first, then the scope's files, then the root's", async () => {
    const base = srv.site("pointer.test", {
      "/robots.txt": { type: "text/plain", body: `User-agent: *\nAllow: /\nSitemap: http://pointer.test:${srv.port}/maps/main.xml\n` },
      "/app/": page("App"),
      "/maps/main.xml": { type: "application/xml", body: "<urlset></urlset>" },
      "/app/sitemap.xml": { type: "application/xml", body: "<urlset></urlset>" },
      "/llms.txt": { type: "text/plain", body: "# Root\n" },
    });
    const { snapshot } = await crawlSite(`${base}/app/`, opts);
    expect(snapshot.sitemap?.url).toBe(`${base}/maps/main.xml`);
    expect(snapshot.llms).toMatchObject({ url: `${base}/llms.txt`, status: 200 });
    expect(paths("pointer.test")).not.toContain("/app/sitemap.xml");
  }, 30_000);
});
