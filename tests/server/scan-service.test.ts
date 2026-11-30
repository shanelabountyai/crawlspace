import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CrawlRefused, defaultPolicy } from "@/lib/crawl";
import { fixtureAgents, fixtureExpected, fixtureSnapshot } from "@/lib/fixtures";
import { generateFixList, RecordedModel } from "@/lib/fixlist";
import { AnthropicModel } from "@/server/anthropic-model";
import { INJECT_KEY } from "@/server/crawl-options";
import { openDb, type Db } from "@/server/db";
import { SAME_URL_REUSE_MS, SCAN_DEADLINE_MS } from "@/server/limits";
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

// PRD-03 requirements 8 to 10 (acceptance 8 and 9): deadline, failures that are recorded or logged, fixed public categories.
describe("scan deadline and failure handling (PRD-03 requirements 8-10)", () => {
  const dbsHere: Db[] = [];
  afterAll(async () => {
    for (const db of dbsHere) await db.$disconnect();
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  const okScan = async () => ({
    card: scanSnapshot(fixtureSnapshot("good-shop"), { agents: fixtureAgents() }),
    snapshot: fixtureSnapshot("good-shop"),
    report: { requests: [], renderEvents: [], skipped: [], notes: [], rendered: true },
  });
  function freshStore() {
    const db = openDb(join(dir, `deadline${n++}.db`));
    dbsHere.push(db);
    return new ScanStore(db);
  }

  it("the deadline is Shane's 10 minutes (D-127)", () => {
    expect(SCAN_DEADLINE_MS).toBe(600_000);
    expect(resolveDeps().limits?.deadlineMs).toBe(600_000);
  });

  it("acceptance 8: a scan that never resolves is failed at the deadline and the next queued scan runs", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const logged: string[] = [];
    const svc = new ScanService(freshStore(), {
      crawl: { guard: testGuard },
      model: null,
      log: (m) => logged.push(m),
      scan: (url) => (url.includes("stuck") ? new Promise(() => undefined) : okScan()),
    });
    const stuck = await svc.submit("https://stuck.test/");
    const next = await svc.submit("https://fine.test/");
    if (!stuck.ok || !next.ok) throw new Error("not accepted");
    await vi.advanceTimersByTimeAsync(SCAN_DEADLINE_MS - 1);
    expect((await svc.store.get(stuck.id))!.status).toBe("running");
    expect((await svc.store.get(next.id))!.status).toBe("queued");
    await vi.advanceTimersByTimeAsync(1);
    await svc.idle();
    const failed = (await svc.store.get(stuck.id))!;
    expect(failed.status).toBe("failed");
    expect(failed.error).toBe("scan failed: It took too long and was stopped");
    expect(failed.finishedAt).not.toBeNull();
    expect((await svc.store.get(next.id))!.status).toBe("done");
    expect(logged.some((m) => m.includes(stuck.id) && m.includes("deadline"))).toBe(true);
  });

  it("a crawl that finishes after its deadline does not overwrite the failure", async () => {
    let finish: (v: Awaited<ReturnType<typeof okScan>>) => void = () => undefined;
    const svc = new ScanService(freshStore(), {
      crawl: { guard: testGuard },
      model: null,
      limits: { deadlineMs: 40 },
      log: () => undefined,
      scan: () => new Promise((resolve) => (finish = resolve)),
    });
    const r = await svc.submit("https://slow.test/");
    if (!r.ok) throw new Error("not accepted");
    await svc.idle();
    expect((await svc.store.get(r.id))!.status).toBe("failed");
    finish(await okScan());
    await new Promise((resolve) => setTimeout(resolve, 60));
    const after = (await svc.store.get(r.id))!;
    expect(after.status).toBe("failed");
    expect(after.report).toBeNull();
  });

  it("acceptance 9: an unexpected error is stored and served as a fixed category; its text and stack go to the log only", async () => {
    const boom = new Error("SQLITE_IOERR: disk I/O error at /app/data/secret-path.db (ECONNRESET 10.1.2.3:5432)");
    const logged: { m: string; cause: unknown }[] = [];
    const svc = new ScanService(freshStore(), {
      crawl: { guard: testGuard },
      model: null,
      log: (m, cause) => logged.push({ m, cause }),
      scan: async () => {
        throw boom;
      },
    });
    const r = await svc.submit("https://broken.test/");
    if (!r.ok) throw new Error("not accepted");
    await svc.idle();
    const view = (await svc.store.get(r.id))!;
    expect(view.status).toBe("failed");
    expect(view.error).toBe("scan failed: Something went wrong on our side");
    const json = JSON.stringify(view);
    for (const leak of ["SQLITE", "secret-path", "ECONNRESET", "10.1.2.3", "at ", boom.stack!.split("\n")[1]!.trim()]) expect(json).not.toContain(leak);
    expect(logged.some((l) => l.cause === boom && l.m.includes(r.id))).toBe(true);
  });

  it("acceptance 9: a failure stored before this change (raw exception text) is served as the fixed category too", async () => {
    const store = freshStore();
    const old = await store.create("https://old.test/");
    // What main wrote: `scan failed: ${message}`
    await store.markFailed(old, "scan failed: getaddrinfo ENOTFOUND intranet.corp\n    at GetAddrInfoReqWrap.onlookup (node:dns:71:26)");
    const view = (await store.get(old))!;
    expect(view.error).toBe("scan failed: Something went wrong on our side");
    expect(JSON.stringify(view)).not.toMatch(/ENOTFOUND|intranet|onlookup/);
    // The crawler's and the guard's own stated reasons, and the restart notice, are still served as written (D-62, D-123)
    const refused = await store.create("https://closed.test/");
    await store.markFailed(refused, "refused: robots.txt disallows CrawlspaceBot from /; not scanning");
    expect((await store.get(refused))!.error).toBe("refused: robots.txt disallows CrawlspaceBot from /; not scanning");
    await store.create("https://waiting.test/");
    await store.failInterrupted();
    expect(JSON.stringify(await store.get(old))).not.toMatch(/ENOTFOUND/);
  });

  it("GET /api/scans/[id] serves only the fixed category", async () => {
    const saved = process.env.DATABASE_FILE;
    const SVC = Symbol.for("crawlspace.scanService");
    process.env.DATABASE_FILE = join(dir, "public-json", "crawlspace.db");
    delete (globalThis as Record<symbol, unknown>)[SVC];
    try {
      const { getScanService } = await import("@/server/scan-service");
      const svc = await getScanService();
      const id = await svc.store.create("https://legacy.test/");
      await svc.store.markFailed(id, "scan failed: connect ECONNREFUSED 10.0.0.5:443");
      const { GET } = await import("@/app/api/scans/[id]/route");
      const res = await GET(new Request(`http://app.local/api/scans/${id}`), { params: Promise.resolve({ id }) });
      const text = await res.text();
      expect(JSON.parse(text)).toMatchObject({ status: "failed", error: "scan failed: Something went wrong on our side" });
      expect(text).not.toMatch(/ECONNREFUSED|10\.0\.0\.5/);
    } finally {
      delete (globalThis as Record<symbol, unknown>)[SVC];
      if (saved === undefined) delete process.env.DATABASE_FILE;
      else process.env.DATABASE_FILE = saved;
    }
  });

  it("requirement 9: when the failure cannot be recorded the error is logged, not swallowed, and the queue moves on", async () => {
    const store = freshStore();
    const logged: { m: string; cause: unknown }[] = [];
    const realFail = store.markFailed.bind(store);
    let breakIt = true;
    store.markFailed = async (id: string, why: string) => {
      if (breakIt) throw new Error("database is locked");
      return realFail(id, why);
    };
    const svc = new ScanService(store, {
      crawl: { guard: testGuard },
      model: null,
      log: (m, cause) => logged.push({ m, cause }),
      scan: (url) => (url.includes("bad") ? Promise.reject(new CrawlRefused("robots.txt returned 503; treating as disallow-all and not scanning")) : okScan()),
    });
    const bad = await svc.submit("https://bad.test/");
    const good = await svc.submit("https://good.test/");
    if (!bad.ok || !good.ok) throw new Error("not accepted");
    await svc.idle();
    breakIt = false;
    const notRecorded = logged.filter((l) => l.m.includes("could not record") && l.m.includes(bad.id));
    expect(notRecorded).toHaveLength(2); // one retry, both logged
    expect((notRecorded[0]!.cause as Error).message).toBe("database is locked");
    expect((await svc.store.get(good.id))!.status).toBe("done");
  });

  it("a scan that is already finished is not turned back into a running or failed one", async () => {
    const store = freshStore();
    const id = await store.create("https://done.test/");
    await store.markRunning(id);
    const { card } = await okScan();
    await store.markDone(id, card, await generateFixList(card), { pageRequests: 1, assetRequests: 0, blockedBrowserRequests: 0, skipped: [], notes: [] });
    await store.markRunning(id);
    await store.markFailed(id, "failed:timeout");
    const view = (await store.get(id))!;
    expect(view.status).toBe("done");
    expect(view.error).toBeNull();
    expect(view.report).not.toBeNull();
  });
});
