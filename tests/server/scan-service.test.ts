import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CrawlRefused, defaultPolicy } from "@/lib/crawl";
import { fixtureAgents, fixtureExpected, fixtureSnapshot } from "@/lib/fixtures";
import { RecordedModel } from "@/lib/fixlist";
import { AnthropicModel } from "@/server/anthropic-model";
import { INJECT_KEY } from "@/server/crawl-options";
import { openDb, type Db } from "@/server/db";
import { SAME_URL_REUSE_MS } from "@/server/limits";
import { scanSnapshot } from "@/lib/scan";
import { resolveDeps, ScanService } from "@/server/scan-service";
import { ScanStore } from "@/server/store";
import { fixtureRoutes, SiteServer, testGuard, testResolver } from "../helpers/site-server";

const dir = mkdtempSync(join(tmpdir(), "cs-svc-"));
let n = 0;
const dbs: Db[] = [];
function store(): ScanStore {
  const db = openDb(join(dir, `s${n++}.db`));
  dbs.push(db);
  return new ScanStore(db);
}

describe("web scan service (same scanner, guard and scoring as the CLI)", () => {
  let srv: SiteServer;
  let shop: string;
  let closed: string;

  beforeAll(async () => {
    srv = await new SiteServer().start();
    shop = srv.site("walledshop.test", fixtureRoutes("walled-shop", `http://walledshop.test:${srv.port}`));
    closed = srv.site("closed.test", { "/robots.txt": { type: "text/plain", body: "User-agent: *\nDisallow: /\n" }, "/": { body: "<h1>x</h1>" } });
  });
  afterAll(async () => {
    await srv.stop();
    for (const db of dbs) await db.$disconnect();
  });

  it("crawls a fixture site end to end, scores it like the engine and stores report + validated fix list", async () => {
    const svc = new ScanService(store(), { crawl: { guard: testGuard }, model: RecordedModel.fromFixture("walled-shop.invented.json", { origin: shop }) });
    const r = await svc.submit(`${shop}/`);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    await svc.idle();
    const view = (await svc.store.get(r.id))!;
    expect(view.status, view.error ?? "").toBe("done");
    const rep = view.report!;
    expect(rep.siteType).toBe("ecommerce");
    const expected = fixtureExpected("walled-shop").checks;
    for (const c of rep.scorecard.checks) {
      if (c.id === "A2") expect(c.status).toBe("not-applicable"); // real agent list is empty until verified (D-10)
      else if (c.id !== "F1") expect(c.status, c.id).toBe(expected[c.id]); // F1 measures the live local server
    }
    // CS-04 through the web path: invented check G1, invented URL, and a passing check (B2) named in prose are dropped
    expect(rep.fixList.dropped.byReason).toMatchObject({ "unknown-check": 1, "unknown-url": 1, "unknown-check-in-text": 1 });
    expect(rep.fixList.dropped.total).toBe(3);
    expect(rep.fixList.source).toBe("mixed");
    const failing = rep.scorecard.checks.filter((c) => c.status === "fail" || c.status === "partial").map((c) => c.id);
    expect(rep.fixList.items.slice(0, 3).map((i) => [i.checkId, i.source])).toEqual([["E3", "llm"], ["A4", "llm"], ["B1", "llm"]]);
    expect(rep.fixList.items.map((i) => i.checkId).sort()).toEqual([...failing].sort());
    expect(rep.crawl.pageRequests).toBeLessThanOrEqual(15);
    expect(srv.hits.filter((h) => h.host === "walledshop.test").every((h) => h.method === "GET")).toBe(true);
  }, 120_000);

  it.each([
    "http://127.0.0.1/",
    "http://[::1]/",
    "http://169.254.169.254/latest/meta-data/",
    "http://10.0.0.1/",
    "http://192.168.1.1/",
    "http://0x7f000001/",
    "http://2130706433/",
    "file:///etc/passwd",
    "ftp://example.com/",
    "http://user:pw@example.com/",
    `http://127.0.0.1:${0}/`,
  ])("CS-03 via the web path: %s is refused before a row or a connection", async (target) => {
    const s = store();
    const svc = new ScanService(s); // production default guard
    const before = srv.hits.length;
    const r = await svc.submit(target.replace(":0/", `:${srv.port}/`));
    expect(r).toMatchObject({ ok: false, status: 400 });
    expect(srv.hits.length).toBe(before);
  });

  it("CS-03 via the web path: a hostname resolving to loopback is refused", async () => {
    const svc = new ScanService(store(), { crawl: { guard: { resolver: testResolver, policy: defaultPolicy } } });
    const before = srv.hits.length;
    const r = await svc.submit(`http://walledshop.test:${srv.port}/`);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/refused: .*127\.0\.0\.1/);
    expect(srv.hits.length).toBe(before);
  });

  it("a robots-closed site ends as a failed scan that says why", async () => {
    const svc = new ScanService(store(), { crawl: { guard: testGuard, render: false } });
    const r = await svc.submit(`${closed}/`);
    if (!r.ok) throw new Error(r.error);
    await svc.idle();
    const v = (await svc.store.get(r.id))!;
    expect(v.status).toBe("failed");
    expect(v.error).toMatch(/^refused: robots\.txt disallows CrawlspaceBot/);
    expect(v.report).toBeNull();
  }, 30_000);

  // PRD-02 requirement 5 (Decision 3c)
  it("a site whose home page answers 404 ends as a stopped scan that says why, with no report", async () => {
    const gone = srv.site("gone.test", { "/": { status: 404, body: "<h1>Not found</h1>" } });
    const svc = new ScanService(store(), { crawl: { guard: testGuard, render: false } });
    const r = await svc.submit(`${gone}/some/deep/link`);
    if (!r.ok) throw new Error(r.error);
    expect(r.url).toBe(`${gone}/some/deep/link`); // the address as entered is kept on the scan (requirement 4)
    await svc.idle();
    const v = (await svc.store.get(r.id))!;
    expect(v.url).toBe(`${gone}/some/deep/link`);
    expect(v.status).toBe("failed");
    expect(v.error).toBe(`refused: the home page ${gone}/ answered HTTP 404; not scanning`);
    expect(v.report).toBeNull();
  }, 30_000);

  it("rejects empty, non-string and over-long input, and caps the queue", async () => {
    const svc = new ScanService(store(), { crawl: { guard: testGuard, render: false }, queueLimit: 1 });
    expect(await svc.submit("")).toMatchObject({ ok: false, status: 400 });
    expect(await svc.submit(42)).toMatchObject({ ok: false, status: 400 });
    expect(await svc.submit(`https://example.com/${"a".repeat(3000)}`)).toMatchObject({ ok: false, status: 400 });
    const first = await svc.submit(`${closed}/`);
    expect(first.ok).toBe(true);
    expect(await svc.submit(`${closed}/`)).toMatchObject({ ok: false, status: 429 });
    await svc.idle();
    expect((await svc.submit(`${closed}/`)).ok).toBe(true);
    await svc.idle();
  }, 30_000);
});

describe("production wiring", () => {
  const saved = process.env.ANTHROPIC_API_KEY;
  afterEach(() => {
    delete (globalThis as Record<symbol, unknown>)[INJECT_KEY];
    if (saved === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = saved;
  });

  it("uses the real SSRF guard and templates when nothing is injected and no key is set", () => {
    delete process.env.ANTHROPIC_API_KEY;
    const d = resolveDeps();
    expect(d.crawl?.guard).toBeUndefined(); // → defaultResolver + defaultPolicy (public addresses only)
    expect(d.model).toBeNull();
  });

  it("uses the live adapter only when a key is set (never called here)", () => {
    process.env.ANTHROPIC_API_KEY = "test-key-not-real";
    expect(resolveDeps().model).toBeInstanceOf(AnthropicModel);
  });

  it("environment variables cannot widen the guard; only the in-process e2e hook can (D-27)", () => {
    process.env.CRAWLSPACE_TEST_GUARD = "1";
    expect(resolveDeps().crawl?.guard).toBeUndefined();
    delete process.env.CRAWLSPACE_TEST_GUARD;
    (globalThis as Record<symbol, unknown>)[INJECT_KEY] = { crawl: { guard: testGuard }, model: null };
    expect(resolveDeps().crawl?.guard).toBe(testGuard);
  });
});

// PRD-03 requirement 3 (acceptance 4): a submit for an address scanned moments ago gets that scan, not a new crawl.
describe("same-URL reuse (PRD-03 requirement 3)", () => {
  const dbsHere: Db[] = [];
  afterAll(async () => {
    for (const db of dbsHere) await db.$disconnect();
  });
  function reuseService(over: Partial<ConstructorParameters<typeof ScanService>[1]> = {}) {
    const db = openDb(join(dir, `reuse${n++}.db`));
    dbsHere.push(db);
    const crawled: string[] = [];
    let now = 5_000_000;
    const card = scanSnapshot(fixtureSnapshot("good-shop"), { agents: fixtureAgents() });
    const svc = new ScanService(new ScanStore(db), {
      crawl: { guard: testGuard },
      model: null,
      limits: { reuseWindowMs: SAME_URL_REUSE_MS, perClientPerHour: 5 },
      now: () => now,
      scan: async (url) => {
        crawled.push(url);
        return { card, snapshot: fixtureSnapshot("good-shop"), report: { requests: [], renderEvents: [], skipped: [], notes: [], rendered: true } };
      },
      ...over,
    });
    return { svc, crawled, tick: (ms: number) => (now += ms) };
  }

  it("the window is Shane's 10 minutes (D-127) and production is wired to it", () => {
    expect(SAME_URL_REUSE_MS).toBe(600_000);
    expect(resolveDeps().limits?.reuseWindowMs).toBe(600_000);
  });

  it("acceptance 4: two submits of the same URL in the window → same id, one crawl, one counted scan", async () => {
    const { svc, crawled, tick } = reuseService({ limits: { reuseWindowMs: SAME_URL_REUSE_MS, perClientPerHour: 1 } });
    const first = await svc.submit("https://shop.test/");
    await svc.idle();
    tick(9 * 60_000);
    const second = await svc.submit("shop.test"); // normalises to the same address
    expect(first.ok && second.ok && second.id === first.id).toBe(true);
    expect(second).toMatchObject({ reused: true });
    await svc.idle();
    expect(crawled).toEqual(["https://shop.test/"]);
    // Reuse is free: the client's one scan this hour is used up, yet the same address is still answered
    expect(await svc.submit("https://other.test/")).toMatchObject({ ok: false, status: 429 });
  });

  it("20 submits of one URL that arrive together → one id, one row, one crawl", async () => {
    const { svc, crawled } = reuseService();
    const results = await Promise.all(Array.from({ length: 20 }, () => svc.submit("https://shop.test/a?b=1")));
    await svc.idle();
    const ids = new Set(results.map((r) => (r.ok ? r.id : "refused")));
    expect(ids.size).toBe(1);
    expect(ids.has("refused")).toBe(false);
    expect(crawled).toHaveLength(1);
  });

  it("after the window the address is crawled again; a different path is a different address", async () => {
    const { svc, crawled, tick } = reuseService();
    const a = await svc.submit("https://shop.test/");
    const b = await svc.submit("https://shop.test/product/1");
    tick(SAME_URL_REUSE_MS);
    const c = await svc.submit("https://shop.test/");
    await svc.idle();
    expect(a.ok && b.ok && c.ok && new Set([a.id, b.id, c.id]).size).toBe(3);
    expect(crawled).toHaveLength(3);
  });

  it("a scan that failed is not handed out again: the next submit crawls afresh", async () => {
    let fail = true;
    const crawled: string[] = [];
    const { svc } = reuseService({
      scan: async (url) => {
        crawled.push(url);
        if (fail) throw new CrawlRefused("the home page https://shop.test/ answered HTTP 500; not scanning");
        return { card: scanSnapshot(fixtureSnapshot("good-shop"), { agents: fixtureAgents() }), snapshot: fixtureSnapshot("good-shop"), report: { requests: [], renderEvents: [], skipped: [], notes: [], rendered: true } };
      },
    });
    const first = await svc.submit("https://shop.test/");
    await svc.idle();
    fail = false;
    const second = await svc.submit("https://shop.test/");
    await svc.idle();
    expect(first.ok && second.ok && first.id !== second.id).toBe(true);
    expect(crawled).toHaveLength(2);
    if (second.ok) expect((await svc.store.get(second.id))!.status).toBe("done");
  });

  it("the operator's rerun is always a new scan (D-40), and a failed insert is not remembered", async () => {
    const { svc, crawled } = reuseService();
    const first = await svc.submit("https://shop.test/");
    const rerun = await svc.submit("https://shop.test/", { operator: true });
    expect(first.ok && rerun.ok && first.id !== rerun.id).toBe(true);
    await svc.idle();
    expect(crawled).toHaveLength(2);

    const broken = reuseService();
    const realCreate = broken.svc.store.create.bind(broken.svc.store);
    broken.svc.store.create = async () => {
      throw new Error("disk full");
    };
    const both = await Promise.allSettled([broken.svc.submit("https://x.test/"), broken.svc.submit("https://x.test/")]);
    expect(both.every((r) => r.status === "rejected")).toBe(true);
    broken.svc.store.create = realCreate;
    expect((await broken.svc.submit("https://x.test/")).ok).toBe(true);
    await broken.svc.idle();
  });
});
