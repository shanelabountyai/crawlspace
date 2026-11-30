import { afterAll, describe, expect, it } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fixtureAgents, fixtureSnapshot } from "@/lib/fixtures";
import { generateFixList } from "@/lib/fixlist";
import { scanSnapshot } from "@/lib/scan";
import { migrate, openDb, type Db } from "@/server/db";
import { EVIDENCE_DETAIL_MAX_CHARS, EVIDENCE_ITEMS_MAX_PER_CHECK, FIX_TEXT_MAX_CHARS } from "@/server/limits";
import { ScanStore, SCAN_ID_RE } from "@/server/store";

const dir = mkdtempSync(join(tmpdir(), "cs-db-"));
const opened: Db[] = [];
const open = (name: string) => {
  const db = openDb(join(dir, name));
  opened.push(db);
  return db;
};
afterAll(async () => {
  for (const db of opened) await db.$disconnect();
});

describe("SQLite storage via Prisma", () => {
  it("applies the committed migrations once, in order", () => {
    const file = join(dir, "m.db");
    expect(migrate(file)).toEqual(["20261116000000_init", "20261118000000_leads"]);
    expect(migrate(file)).toEqual([]);
  });

  it("stores a scan through its lifecycle and reads the report back intact", async () => {
    const store = new ScanStore(open("a.db"));
    const id = await store.create("https://broken-jsonld-shop.example/");
    expect(id).toMatch(SCAN_ID_RE);
    expect((await store.get(id))!.status).toBe("queued");
    await store.markRunning(id);
    const running = (await store.get(id))!;
    expect(running.status).toBe("running");
    expect(running.startedAt).not.toBeNull();

    const card = scanSnapshot(fixtureSnapshot("broken-jsonld-shop"), { agents: fixtureAgents() });
    const fixList = await generateFixList(card);
    const crawl = { pageRequests: 7, assetRequests: 0, blockedBrowserRequests: 2, skipped: [], notes: ["n"] };
    await store.markDone(id, card, fixList, crawl);
    const done = (await store.get(id))!;
    expect(done.status).toBe("done");
    expect(done.report!.scorecard).toEqual(card);
    expect(done.report!.fixList).toEqual(fixList);
    expect(done.report!.crawl).toEqual(crawl);
    expect(done.report!.overall).toBe(card.overall);
    expect(done.report!.siteType).toBe("ecommerce");
  });

  it("records failures and fails scans interrupted by a restart", async () => {
    const file = "b.db";
    const store = new ScanStore(open(file));
    const a = await store.create("https://a.example/");
    const b = await store.create("https://b.example/");
    const c = await store.create("https://c.example/");
    await store.markRunning(b);
    await store.markFailed(c, "refused: robots.txt disallows CrawlspaceBot");
    const after = new ScanStore(open(file)); // a second process on the same file
    expect(await after.failInterrupted()).toBe(2);
    for (const id of [a, b]) expect((await after.get(id))!.error).toMatch(/interrupted/);
    expect((await after.get(c))!.error).toMatch(/robots/);
  });

  it("unknown or malformed ids read as null", async () => {
    const store = new ScanStore(open("c.db"));
    expect(await store.get("nope")).toBeNull();
    expect(await store.get("AAAAAAAAAAAAAAAA")).toBeNull();
  });
});

// PRD-03 requirement 6 (acceptance 7; review 2026-11-20, CQ-5): evidence is clipped where it is stored, scores are not touched.
describe("evidence clip at the store boundary (PRD-03 requirement 6)", () => {
  const big = "A".repeat(1024 * 1024);
  /** js-only-shop with a 1 MB <h1> on three pages, raw and rendered. */
  function hugeSnapshot() {
    const snap = fixtureSnapshot("js-only-shop");
    let touched = 0;
    for (const p of snap.pages) {
      if (touched === 3) break;
      // only in the rendered page (PRD-04): a heading that needs JavaScript is a failing item, which the fix list quotes,
      // as it quoted every item before; the raw page still carries the megabyte, in a comment
      p.rawHtml = p.rawHtml.replace(/<\/body>/i, `<!-- ${big} --></body>`);
      p.renderedHtml = p.renderedHtml.replace(/<h1[^>]*>[\s\S]*?<\/h1>/i, `<h1>${big}</h1>`);
      if (!p.renderedHtml.includes(big)) p.renderedHtml = p.renderedHtml.replace(/<\/body>/i, `<h1>${big}</h1></body>`);
      touched++;
    }
    expect(touched).toBe(3);
    return snap;
  }
  const rowChars = async (db: Db, id: string) => {
    const r = (await db.report.findUnique({ where: { scanId: id } }))!;
    return { scorecard: r.scorecard.length, fixList: r.fixList.length, crawl: r.crawl.length, overall: r.overall };
  };

  it("the clip is Shane's 2,000 characters (D-127)", () => {
    expect(EVIDENCE_DETAIL_MAX_CHARS).toBe(2000);
  });

  it("acceptance 7: a 1 MB <h1> on 3 pages → the stored row is small; score, categories and every status equal the unclipped scan", async () => {
    const db = open("clip.db");
    const store = new ScanStore(db);
    const card = scanSnapshot(hugeSnapshot(), { agents: fixtureAgents() });
    const fixList = await generateFixList(card);
    const unclipped = JSON.stringify(card).length + JSON.stringify(fixList).length;
    expect(unclipped).toBeGreaterThan(2_000_000); // the finding: megabytes per scan before the clip
    expect(Math.max(...card.checks.flatMap((c) => c.evidence.map((e) => e.detail.length)))).toBeGreaterThan(1_000_000);

    const id = await store.create(card.url);
    await store.markRunning(id);
    await store.markDone(id, card, fixList, { pageRequests: 4, assetRequests: 0, blockedBrowserRequests: 0, skipped: [], notes: [] });
    const row = await rowChars(db, id);
    expect(row.scorecard + row.fixList + row.crawl).toBeLessThan(100_000);

    const stored = (await store.get(id))!.report!;
    for (const c of stored.scorecard.checks) for (const e of c.evidence) expect(e.detail.length).toBeLessThanOrEqual(EVIDENCE_DETAIL_MAX_CHARS);
    for (const f of stored.fixList.items) for (const t of [f.title, f.why, f.how]) expect(t.length).toBeLessThanOrEqual(FIX_TEXT_MAX_CHARS);
    expect(stored.overall).toBe(card.overall);
    expect(row.overall).toBe(card.overall);
    expect(stored.scorecard.overall).toBe(card.overall);
    expect(stored.scorecard.categories).toEqual(card.categories);
    expect(stored.scorecard.checks.map((c) => [c.id, c.status, c.weight])).toEqual(card.checks.map((c) => [c.id, c.status, c.weight]));
    expect(stored.fixList.items.map((f) => f.checkId)).toEqual(fixList.items.map((f) => f.checkId));
    // What was cut says so, and the caller's own objects are left as they were
    expect(stored.scorecard.checks.flatMap((c) => c.evidence).some((e) => e.detail.endsWith("…"))).toBe(true);
    expect(JSON.stringify(card).length + JSON.stringify(fixList).length).toBe(unclipped);
  });

  it("a page with thousands of findings stores at most EVIDENCE_ITEMS_MAX_PER_CHECK items per check, with the rest counted", async () => {
    const db = open("clip-count.db");
    const store = new ScanStore(db);
    const card = scanSnapshot(fixtureSnapshot("good-shop"), { agents: fixtureAgents() });
    const many = { ...card, checks: card.checks.map((c, i) => (i === 0 ? { ...c, evidence: Array.from({ length: 5000 }, (_, k) => ({ url: `${card.url}?k=${k}`, selector: `input#${"s".repeat(5000)}`, detail: `field ${k} has no label` })) } : c)) };
    const id = await store.create(card.url);
    await store.markDone(id, many, await generateFixList(card), { pageRequests: 1, assetRequests: 0, blockedBrowserRequests: 0, skipped: [{ url: "u".repeat(9000), reason: "r".repeat(9000) }], notes: ["n".repeat(9000)] });
    const stored = (await store.get(id))!.report!;
    const ev = stored.scorecard.checks[0]!.evidence;
    expect(ev).toHaveLength(EVIDENCE_ITEMS_MAX_PER_CHECK + 1);
    expect(ev.at(-1)!.detail).toBe(`${5000 - EVIDENCE_ITEMS_MAX_PER_CHECK} more items like these were found and not kept`);
    expect(ev[0]!.selector!.length).toBeLessThanOrEqual(EVIDENCE_DETAIL_MAX_CHARS);
    expect(stored.crawl.skipped[0]!.reason.length).toBeLessThanOrEqual(EVIDENCE_DETAIL_MAX_CHARS);
    expect(stored.crawl.notes[0]!.length).toBeLessThanOrEqual(EVIDENCE_DETAIL_MAX_CHARS);
    expect(stored.scorecard.checks.slice(1)).toEqual(card.checks.slice(1));
    const row = await rowChars(db, id);
    expect(row.scorecard).toBeLessThan(600_000);
  });

  it("evidence inside the limits is stored exactly as produced (every fixture)", async () => {
    const store = new ScanStore(open("clip-same.db"));
    for (const name of ["good-shop", "walled-shop", "js-only-shop", "good-event", "broken-jsonld-shop"]) {
      const card = scanSnapshot(fixtureSnapshot(name), { agents: fixtureAgents() });
      const fixList = await generateFixList(card);
      const id = await store.create(card.url);
      await store.markDone(id, card, fixList, { pageRequests: 1, assetRequests: 0, blockedBrowserRequests: 0, skipped: [], notes: [] });
      const r = (await store.get(id))!.report!;
      expect(r.scorecard, name).toEqual(card);
      expect(r.fixList, name).toEqual(fixList);
    }
  });
});
