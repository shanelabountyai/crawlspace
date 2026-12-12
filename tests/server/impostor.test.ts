import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordedEngine } from "@/lib/impostor";
import { renderReportPdf } from "@/lib/report/pdf";
import { openDb, type Db } from "@/server/db";
import { ImpostorService } from "@/server/impostor-service";
import { IMPOSTOR_CACHE_MS, IMPOSTOR_PER_CLIENT_PER_HOUR, IMPOSTOR_PER_HOUR_TOTAL, PRODUCTION_IMPOSTOR_LIMITS, PDF_PER_CLIENT_PER_HOUR, PDF_PER_HOUR_TOTAL } from "@/server/limits";
import { resolveDeps, ScanService } from "@/server/scan-service";
import { ScanStore } from "@/server/store";
import { pdfText } from "../helpers/pdf-text";
import { brindlewoodRoutes, SiteServer, testGuard } from "../helpers/site-server";

const dir = mkdtempSync(join(tmpdir(), "cs-imp-"));
let n = 0;
const dbs: Db[] = [];
function store(): ScanStore {
  const db = openDb(join(dir, `i${n++}.db`));
  dbs.push(db);
  return new ScanStore(db);
}
const VERDICT_WORDS = /impostor|fake|scam/i;
const recorded = () => RecordedEngine.fromFixture("brindlewood.recorded.json");

describe("impostor check through the scan service (PRD-08)", () => {
  let srv: SiteServer;
  let site: string;
  beforeAll(async () => {
    srv = await new SiteServer().start();
    site = srv.site("brindlewood.test", brindlewoodRoutes());
  });
  afterAll(async () => {
    await srv.stop();
    for (const db of dbs) await db.$disconnect();
  });

  async function scan(svc: ScanService, opts: Parameters<ScanService["submit"]>[1] = {}) {
    const r = await svc.submit(`${site}/`, opts);
    if (!r.ok) throw new Error(r.error);
    await svc.idle();
    const view = (await svc.store.get(r.id))!;
    expect(view.status, view.error ?? "").toBe("done");
    return { id: r.id, view };
  }

  it("unticked: the scan is exactly as before: no section, no engine asked, nothing extra stored", async () => {
    const engine = recorded();
    const s = store();
    const svc = new ScanService(s, { crawl: { guard: testGuard }, impostor: new ImpostorService([engine]) });
    const { id, view } = await scan(svc);
    expect(view.report!.citedSites).toBeUndefined();
    expect(engine.asked).toHaveLength(0);
    expect(await s.impostorRecord(id)).toBeNull();
    const row = await dbs[dbs.length - 1]!.report.findUnique({ where: { scanId: id } });
    expect(JSON.parse(row!.crawl)).not.toHaveProperty("impostor");
  }, 60_000);

  it("no engine key: the section says the check is not available and the score is the same as an unticked scan", async () => {
    const plain = await scan(new ScanService(store(), { crawl: { guard: testGuard } }));
    const ticked = await scan(new ScanService(store(), { crawl: { guard: testGuard } }), { impostor: { brand: null, extraDomains: [] } });
    const imp = ticked.view.report!.citedSites!;
    expect(imp.status).toBe("unavailable");
    expect(imp.questions).toBe(0);
    expect(ticked.view.report!.overall).toBe(plain.view.report!.overall);
    expect(ticked.view.report!.scorecard.categories).toEqual(plain.view.report!.scorecard.categories);
    // production wiring with no key set: no engines
    const prev = process.env.PERPLEXITY_API_KEY;
    delete process.env.PERPLEXITY_API_KEY;
    expect(resolveDeps().impostor!.engines).toEqual([]);
    if (prev !== undefined) process.env.PERPLEXITY_API_KEY = prev;
  }, 60_000);

  it("recorded answers: two flagged hosts, the public view holds only the count and the first, the PDF holds both with full evidence", async () => {
    const engine = recorded();
    const s = store();
    const svc = new ScanService(s, { crawl: { guard: testGuard }, impostor: new ImpostorService([engine]) });
    const { id, view } = await scan(svc, { impostor: { brand: null, extraDomains: ["brindlewood.de"] } });
    expect(engine.asked).toHaveLength(8);
    const imp = view.report!.citedSites!;
    expect(imp).toMatchObject({ status: "done", brand: "Brindlewood", brandSource: "jsonld", ownedDomains: ["brindlewood.test", "brindlewood.de"], flaggedCount: 2 });
    expect(imp.counts).toEqual({ owned: 1, "look-alike": 2, other: 1 });
    expect(imp.first!.host).toBe("brindlewood-refunds.example");
    expect(imp.first!.evidence).toHaveLength(1);
    // requirement 11: the second host and the full log are not in the public view (the JSON API serves this view)
    expect(JSON.stringify(view)).not.toContain("brindlewod.test");
    expect(JSON.stringify(imp)).not.toMatch(VERDICT_WORDS);
    // review 2026-12-12 (D-194): the public JSON view, keys included, has no verdict word over a named host
    expect(Object.keys(view.report!)).toContain("citedSites");
    expect(Object.keys(view.report!)).not.toContain("impostor");
    expect(JSON.stringify({ ...view.report!, scorecard: undefined, fixList: undefined })).not.toMatch(VERDICT_WORDS);

    const record = (await s.impostorRecord(id))!;
    expect(record.answers).toHaveLength(8);
    const r = view.report!;
    const text = pdfText(await renderReportPdf({ finalUrl: r.finalUrl, scorecard: r.scorecard, fixList: r.fixList, crawl: r.crawl, impostor: record }));
    expect(text).toContain("What AI assistants cite for Brindlewood");
    expect(text).toContain("brindlewood-refunds.example: a site not on your list of domains, cited as a source for Brindlewood.");
    expect(text).toContain("brindlewod.test: a site not on your list of domains, cited as a source for Brindlewood.");
    expect(text).toContain("https://brindlewod.test/login");
    expect(text).toContain("Where do I log in to my Brindlewood account?");
    expect(text).toContain("Recorded answers (test fixture)");
    expect(text).toContain("Every question asked");
    expect(text).toContain("We did not visit these sites or check who owns them.");
    expect(text).not.toMatch(VERDICT_WORDS);
  }, 60_000);

  it("the operator's rerun re-classifies the stored answers and asks no engine (requirement 9)", async () => {
    const engine = recorded();
    const s = store();
    const svc = new ScanService(s, { crawl: { guard: testGuard }, impostor: new ImpostorService([engine]) });
    const first = await scan(svc, { impostor: { brand: null, extraDomains: [] } });
    const before = engine.asked.length;
    const record = (await s.impostorRecord(first.id))!;
    const again = await scan(svc, { operator: true, impostor: { rerunOf: record } });
    expect(engine.asked.length).toBe(before); // no engine call
    const a = first.view.report!.citedSites!;
    const b = again.view.report!.citedSites!;
    expect(b.reusedFrom).toBe("rerun");
    expect({ ...b, reusedFrom: undefined }).toEqual({ ...a, reusedFrom: undefined });
    expect((await s.impostorRecord(again.id))!.answers).toEqual(record.answers);
  }, 60_000);

  it("a check of the same brand within 24 hours reuses the stored answers; after the window it asks again", async () => {
    let now = Date.parse("2026-12-12T10:00:00Z");
    const engine = recorded();
    const imp = new ImpostorService([engine], { cacheMs: IMPOSTOR_CACHE_MS }, { now: () => now });
    const svc = new ScanService(store(), { crawl: { guard: testGuard }, impostor: imp });
    await scan(svc, { impostor: { brand: null, extraDomains: [] } });
    expect(engine.asked).toHaveLength(8);
    now += IMPOSTOR_CACHE_MS - 1;
    const cached = await scan(svc, { impostor: { brand: null, extraDomains: [] } });
    expect(engine.asked).toHaveLength(8);
    expect(cached.view.report!.citedSites).toMatchObject({ reusedFrom: "cache", flaggedCount: 2, ranAt: "2026-12-12T10:00:00.000Z" });
    now += 1;
    await scan(svc, { impostor: { brand: null, extraDomains: [] } });
    expect(engine.asked).toHaveLength(16);
  }, 90_000);

  it("caps: per visitor per hour and in total, separate from the scan limits; a capped check reads 'limited' and the scan still finishes", async () => {
    const engine = recorded();
    const imp = new ImpostorService([engine], { perClientPerHour: 1, totalPerHour: 2, cacheMs: 0 });
    const svc = new ScanService(store(), { crawl: { guard: testGuard }, impostor: imp });
    const req = { impostor: { brand: null, extraDomains: [] } };
    expect((await scan(svc, { ...req, client: "a" })).view.report!.citedSites!.status).toBe("done");
    expect((await scan(svc, { ...req, client: "a" })).view.report!.citedSites!.status).toBe("limited");
    expect((await scan(svc, { ...req, client: "b" })).view.report!.citedSites!.status).toBe("done");
    expect((await scan(svc, { ...req, client: "c" })).view.report!.citedSites!.status).toBe("limited"); // total of 2 reached
    expect(engine.asked).toHaveLength(16);
  }, 120_000);

  it("the production numbers are Shane's (D-175): 5 per visitor per hour, 50 in total (the PDF gate's), a 24-hour cache", () => {
    expect([IMPOSTOR_PER_CLIENT_PER_HOUR, IMPOSTOR_PER_HOUR_TOTAL]).toEqual([PDF_PER_CLIENT_PER_HOUR, PDF_PER_HOUR_TOTAL]);
    expect(PRODUCTION_IMPOSTOR_LIMITS).toEqual({ perClientPerHour: 5, totalPerHour: 50, cacheMs: 24 * 3_600_000 });
  });

  it("an engine that fails every question: the scan finishes and the section says how many got no answer", async () => {
    const svc = new ScanService(store(), { crawl: { guard: testGuard }, impostor: new ImpostorService([RecordedEngine.failing()]), log: () => {} });
    const { view } = await scan(svc, { impostor: { brand: "Brindlewood", extraDomains: [] } });
    expect(view.report!.citedSites).toMatchObject({ status: "done", brandSource: "visitor", failed: 8, flaggedCount: 0 });
  }, 60_000);

  it("a stored report without the field reads as not run; a malformed one too", async () => {
    const s = store();
    const db = dbs[dbs.length - 1]!;
    const id = await s.create("https://brindlewood.test/");
    const svc = new ScanService(store(), { crawl: { guard: testGuard } });
    const { view } = await scan(svc);
    await s.markDone(id, view.report!.scorecard, view.report!.fixList, view.report!.crawl);
    expect((await s.get(id))!.report!.citedSites).toBeUndefined();
    const row = await db.report.findUnique({ where: { scanId: id } });
    await db.report.update({ where: { scanId: id }, data: { crawl: JSON.stringify({ ...JSON.parse(row!.crawl), impostor: { version: 2 } }) } });
    expect((await s.get(id))!.report!.citedSites).toBeUndefined();
    expect(await s.impostorRecord(id)).toBeNull();
  }, 60_000);
});
