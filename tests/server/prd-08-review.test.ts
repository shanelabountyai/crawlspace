// Post-merge review of PRD-08, 2026-12-12 (docs/reviews/prd-08-postmerge-2026-12-12.md; D-189 to D-194): the parts
// that need the scan service and the database.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fixtureAgents, fixtureSnapshot } from "@/lib/fixtures";
import { RecordedEngine } from "@/lib/impostor";
import { scanSnapshot } from "@/lib/scan";
import { openDb, type Db } from "@/server/db";
import { ImpostorService } from "@/server/impostor-service";
import { REPORT_RETENTION_DAYS, SAME_URL_REUSE_MS } from "@/server/limits";
import { brandCheckAvailable } from "@/server/answer-engines";
import { ScanService } from "@/server/scan-service";
import { ScanStore } from "@/server/store";
import { brindlewoodRoutes, SiteServer, testGuard } from "../helpers/site-server";

const dir = mkdtempSync(join(tmpdir(), "cs-imp-review-"));
let n = 0;
const dbs: Db[] = [];
function db(): Db {
  const d = openDb(join(dir, `v${n++}.db`));
  dbs.push(d);
  return d;
}
afterAll(async () => {
  for (const d of dbs) await d.$disconnect();
});
const recorded = () => RecordedEngine.fromFixture("brindlewood.recorded.json");
const TICKED = { impostor: { brand: "Brindlewood", extraDomains: [] } };

describe("MF-3 a ticked box does not get around the same-address window when no engine can be asked (D-190)", () => {
  function service(impostor?: ImpostorService) {
    const crawled: string[] = [];
    let now = 5_000_000;
    const card = scanSnapshot(fixtureSnapshot("good-shop"), { agents: fixtureAgents() });
    const svc = new ScanService(new ScanStore(db()), {
      crawl: { guard: testGuard },
      model: null,
      limits: { reuseWindowMs: SAME_URL_REUSE_MS },
      now: () => now,
      scan: async (url) => {
        crawled.push(url);
        return { card, snapshot: fixtureSnapshot("good-shop"), report: { requests: [], renderEvents: [], skipped: [], notes: [], rendered: true } };
      },
      ...(impostor ? { impostor } : {}),
    });
    return { svc, crawled, tick: (ms: number) => (now += ms) };
  }
  const ok = async (svc: ScanService, opts = {}) => {
    const r = await svc.submit("https://shop.test/", opts);
    if (!r.ok) throw new Error(r.error);
    await svc.idle();
    return r;
  };

  it("no engine: ticked submits of one address in the window crawl once; after the window they crawl again", async () => {
    const { svc, crawled, tick } = service();
    const first = await ok(svc, TICKED);
    const second = await ok(svc, TICKED);
    const third = await ok(svc, TICKED);
    expect([second.id, third.id]).toEqual([first.id, first.id]);
    expect(crawled).toHaveLength(1);
    expect((await svc.store.get(first.id))!.report!.citedSites!.status).toBe("unavailable");
    tick(SAME_URL_REUSE_MS);
    expect((await ok(svc, TICKED)).id).not.toBe(first.id);
    expect(crawled).toHaveLength(2);
  });

  it("a ticked scan is never handed to an unticked submit, nor the other way round", async () => {
    const { svc, crawled } = service();
    const ticked = await ok(svc, TICKED);
    const plain = await ok(svc);
    expect(plain.id).not.toBe(ticked.id);
    expect((await svc.store.get(plain.id))!.report!.citedSites).toBeUndefined();
    expect((await ok(svc)).id).toBe(plain.id);
    expect((await ok(svc, TICKED)).id).toBe(ticked.id);
    expect(crawled).toHaveLength(2);
  });

  it("with an engine, a ticked scan still asks afresh (D-184 unchanged)", async () => {
    const { svc, crawled } = service(new ImpostorService([recorded()]));
    const first = await ok(svc, TICKED);
    expect((await ok(svc, TICKED)).id).not.toBe(first.id);
    expect(crawled).toHaveLength(2);
  });

  it("the form's flag is off with no key and no injected engine", () => {
    const prev = process.env.PERPLEXITY_API_KEY;
    delete process.env.PERPLEXITY_API_KEY;
    expect(brandCheckAvailable()).toBe(false);
    if (prev !== undefined) process.env.PERPLEXITY_API_KEY = prev;
  });
});

describe("through a real crawl of the fixture brand", () => {
  let srv: SiteServer;
  let site: string;
  beforeAll(async () => {
    srv = await new SiteServer().start();
    site = srv.site("brindlewood.test", brindlewoodRoutes());
  });
  afterAll(async () => {
    await srv.stop();
  });
  async function scan(svc: ScanService, opts: Parameters<ScanService["submit"]>[1] = {}) {
    const r = await svc.submit(`${site}/`, opts);
    if (!r.ok) throw new Error(r.error);
    await svc.idle();
    return { id: r.id, view: (await svc.store.get(r.id))! };
  }

  it("the check with recorded answers changes nothing in the score, the scorecard or the fix list (D-174 2a)", async () => {
    const plain = await scan(new ScanService(new ScanStore(db()), { crawl: { guard: testGuard }, impostor: new ImpostorService([recorded()]) }));
    const ticked = await scan(new ScanService(new ScanStore(db()), { crawl: { guard: testGuard }, impostor: new ImpostorService([recorded()]) }), { impostor: { brand: null, extraDomains: [] } });
    expect(ticked.view.report!.citedSites!.flaggedCount).toBe(2);
    expect(ticked.view.report!.overall).toBe(plain.view.report!.overall);
    expect(ticked.view.report!.scorecard.categories).toEqual(plain.view.report!.scorecard.categories);
    const checks = (v: typeof plain.view) => v.report!.scorecard.checks.map((c) => [c.id, c.status, c.weight]);
    expect(checks(ticked.view)).toEqual(checks(plain.view));
    expect(ticked.view.report!.fixList.items.map((i) => i.checkId)).toEqual(plain.view.report!.fixList.items.map((i) => i.checkId));
  }, 120_000);

  it("retention empties the stored answers with the report (D-131, D-182)", async () => {
    const d = db();
    const store = new ScanStore(d);
    const svc = new ScanService(store, { crawl: { guard: testGuard }, impostor: new ImpostorService([recorded()]) });
    const { id } = await scan(svc, { impostor: { brand: null, extraDomains: [] } });
    expect((await store.impostorRecord(id))!.answers).toHaveLength(8);
    expect(await store.pruneReports(new Date(Date.now() - REPORT_RETENTION_DAYS * 24 * 3_600_000))).toBe(0); // not old enough
    expect(await store.impostorRecord(id)).not.toBeNull();
    expect(await store.pruneReports(new Date(Date.now() + 1000))).toBe(1);
    expect(await store.impostorRecord(id)).toBeNull();
    const view = (await store.get(id))!;
    expect(view.expired).toBe(true);
    expect(view.report).toBeNull();
    expect((await d.report.findUnique({ where: { scanId: id } }))!.crawl).toBe("");
  }, 60_000);
});
