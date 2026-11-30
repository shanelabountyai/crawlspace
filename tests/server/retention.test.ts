// PRD-03 requirement 7 (owner decision 4, D-127): after 90 days a report's blobs are emptied; the scan row and its leads stay.
import { afterAll, describe, expect, it } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fixtureAgents, fixtureSnapshot } from "@/lib/fixtures";
import { generateFixList } from "@/lib/fixlist";
import { scanSnapshot } from "@/lib/scan";
import { openDb, type Db } from "@/server/db";
import { LeadService, scanPdf } from "@/server/lead-service";
import { REPORT_RETENTION_DAYS } from "@/server/limits";
import { ScanService } from "@/server/scan-service";
import { LeadStore, listScans, ScanStore } from "@/server/store";

const dir = mkdtempSync(join(tmpdir(), "cs-retention-"));
const opened: Db[] = [];
let n = 0;
const open = (file = `r${n++}.db`) => {
  const db = openDb(join(dir, file));
  opened.push(db);
  return db;
};
afterAll(async () => {
  for (const db of opened) await db.$disconnect();
});

const DAY = 24 * 3_600_000;
const NOW = new Date("2027-03-01T12:00:00Z");
const daysAgo = (d: number) => new Date(NOW.getTime() - d * DAY);
const cutoff = () => daysAgo(REPORT_RETENTION_DAYS);

async function doneScanAt(db: Db, when: Date, fixture = "walled-shop") {
  const scans = new ScanStore(db, () => when);
  const card = scanSnapshot(fixtureSnapshot(fixture), { agents: fixtureAgents() });
  const id = await scans.create(card.url);
  await scans.markRunning(id);
  await scans.markDone(id, card, await generateFixList(card), { pageRequests: 4, assetRequests: 1, blockedBrowserRequests: 0, skipped: [], notes: ["n"] });
  return { id, card };
}

describe("report retention (PRD-03 requirement 7)", () => {
  it("the age is Shane's 90 days (D-127)", () => {
    expect(REPORT_RETENTION_DAYS).toBe(90);
  });

  it("a report older than 90 days loses its scorecard and fix list; the scan row, its score and its leads stay", async () => {
    const db = open();
    const scans = new ScanStore(db);
    const leads = new LeadStore(db, () => daysAgo(100));
    const old = await doneScanAt(db, daysAgo(91));
    const edge = await doneScanAt(db, new Date(cutoff().getTime() + 1000), "good-shop"); // 90 days less a second
    const fresh = await doneScanAt(db, daysAgo(1), "good-event");
    await leads.create(old.id, "kept@x.example");

    expect(await scans.pruneReports(cutoff())).toBe(1);

    const row = (await db.report.findUnique({ where: { scanId: old.id } }))!;
    expect([row.scorecard, row.fixList, row.crawl]).toEqual(["", "", ""]);
    expect(row).toMatchObject({ overall: old.card.overall, finalUrl: old.card.url, siteType: old.card.siteType });
    const view = (await scans.get(old.id))!;
    expect(view).toMatchObject({ id: old.id, url: old.card.url, status: "done", error: null, report: null, expired: true });
    expect(view.createdAt).toBe(daysAgo(91).toISOString());
    expect(await leads.list()).toMatchObject([{ scanId: old.id, email: "kept@x.example" }]);

    for (const kept of [edge, fresh]) {
      const v = (await scans.get(kept.id))!;
      expect(v.expired).toBe(false);
      expect(v.report!.scorecard).toEqual(kept.card);
    }
    expect(await scans.pruneReports(cutoff())).toBe(0); // nothing left to do; safe to run again
  });

  it("the operator list still shows the pruned scan with its site, date and score (D-40)", async () => {
    const db = open();
    const old = await doneScanAt(db, daysAgo(200));
    const fresh = await doneScanAt(db, daysAgo(2), "good-shop");
    await new ScanStore(db).pruneReports(cutoff());
    const list = await listScans(db);
    expect(list.find((s) => s.id === old.id)).toMatchObject({ url: old.card.url, status: "done", overall: old.card.overall, categories: null, expired: true, createdAt: daysAgo(200).toISOString() });
    expect(list.find((s) => s.id === fresh.id)).toMatchObject({ overall: fresh.card.overall, categories: fresh.card.categories, expired: false });
  });

  it("rows that are not finished reports are left alone: queued, running, failed, and old scans without a report", async () => {
    const db = open();
    const then = daysAgo(300);
    const scans = new ScanStore(db, () => then);
    const queued = await scans.create("https://q.example/");
    const running = await scans.create("https://r.example/");
    await scans.markRunning(running);
    const failed = await scans.create("https://f.example/");
    await scans.markFailed(failed, "refused: robots.txt disallows CrawlspaceBot from /; not scanning");
    expect(await scans.pruneReports(cutoff())).toBe(0);
    expect((await scans.get(queued))!).toMatchObject({ status: "queued", expired: false });
    expect((await scans.get(running))!).toMatchObject({ status: "running", expired: false });
    expect((await scans.get(failed))!).toMatchObject({ status: "failed", expired: false, error: "refused: robots.txt disallows CrawlspaceBot from /; not scanning" });
    expect(await db.scan.count()).toBe(3);
  });

  it("many old reports are all pruned in one call", async () => {
    const db = open();
    const scans = new ScanStore(db, () => daysAgo(120));
    const card = scanSnapshot(fixtureSnapshot("good-shop"), { agents: fixtureAgents() });
    const fixList = await generateFixList(card);
    for (let i = 0; i < 620; i++) {
      const id = await scans.create(`https://old${i}.example/`);
      await scans.markDone(id, card, fixList, { pageRequests: 1, assetRequests: 0, blockedBrowserRequests: 0, skipped: [], notes: [] });
    }
    expect(await scans.pruneReports(cutoff())).toBe(620);
    expect(await db.report.count({ where: { scorecard: { not: "" } } })).toBe(0);
    expect(await db.scan.count()).toBe(620);
  }, 60_000);

  it("the PDF gate and the operator PDF answer plainly for an expired report, and no lead is stored for it", async () => {
    const db = open();
    const scans = new ScanStore(db);
    const leads = new LeadStore(db);
    const old = await doneScanAt(db, daysAgo(95));
    await scans.pruneReports(cutoff());
    expect(await scanPdf(scans, old.id)).toBeNull();
    const r = await new LeadService(scans, leads, null).requestPdf(old.id, "late@x.example", "");
    expect(r).toEqual({ ok: false, status: 410, error: "this report has expired; scan the site again" });
    expect(await leads.list()).toHaveLength(0);
  });

  it("the service prunes when asked, at most every few hours after a scan, and a failing prune is logged, not thrown", async () => {
    const db = open();
    const old = await doneScanAt(db, new Date(Date.now() - 91 * DAY));
    const store = new ScanStore(db);
    const logged: string[] = [];
    let now = 1_000_000;
    const svc = new ScanService(store, { model: null, now: () => now, log: (m) => logged.push(m) });
    expect(await svc.prune()).toBe(1);
    expect((await store.get(old.id))!.expired).toBe(true);
    expect(logged.join("\n")).toMatch(/1 report\(s\) older than 90 days/);
    const again = await doneScanAt(db, new Date(Date.now() - 91 * DAY));
    expect(await svc.prune()).toBe(0); // too soon
    expect((await store.get(again.id))!.expired).toBe(false);
    now += 6 * 3_600_000;
    expect(await svc.prune()).toBe(1);
    store.pruneReports = async () => {
      throw new Error("database is locked");
    };
    now += 6 * 3_600_000;
    expect(await svc.prune()).toBe(0);
    expect(logged.at(-1)).toMatch(/could not prune/);
  });

  it("start-up prunes: an existing database with an old report is opened and pruned by getScanService", async () => {
    const file = join(dir, "startup", "crawlspace.db");
    const db = open(join("startup", "crawlspace.db"));
    const old = await doneScanAt(db, new Date(Date.now() - 400 * DAY));
    const fresh = await doneScanAt(db, new Date(Date.now() - 5 * DAY), "good-shop");
    const saved = process.env.DATABASE_FILE;
    const SVC = Symbol.for("crawlspace.scanService");
    process.env.DATABASE_FILE = file;
    delete (globalThis as Record<symbol, unknown>)[SVC];
    try {
      const { getScanService } = await import("@/server/scan-service");
      const svc = await getScanService();
      expect((await svc.store.get(old.id))!).toMatchObject({ status: "done", expired: true, report: null });
      expect((await svc.store.get(fresh.id))!.report).not.toBeNull();
    } finally {
      delete (globalThis as Record<symbol, unknown>)[SVC];
      if (saved === undefined) delete process.env.DATABASE_FILE;
      else process.env.DATABASE_FILE = saved;
    }
  });
});
