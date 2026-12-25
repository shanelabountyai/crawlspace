import { describe, expect, it } from "vitest";
import { AUDIT_TEXT, auditFileName, buildAudit, diffScans, EFFORT, parseAuditRecord, renderAuditPdf, sameTarget, type AuditRecord } from "@/lib/audit";
import { EVIDENCE_PRINTED } from "@/lib/audit/pdf";
import { CHECKS } from "@/lib/checks/registry";
import { fixtureAgents, fixtureSnapshot, listFixtures } from "@/lib/fixtures";
import { generateFixList, RecordedModel, TEMPLATES } from "@/lib/fixlist";
import { formatScore } from "@/lib/report/grade";
import { pdfSafe } from "@/lib/report/pdf";
import { scanSnapshot } from "@/lib/scan";
import type { Snapshot } from "@/lib/snapshot";
import { pdfPageTexts, pdfText } from "../helpers/pdf-text";

async function record(snapshot: Snapshot, model: RecordedModel | null = null): Promise<AuditRecord> {
  const card = scanSnapshot(snapshot, { agents: fixtureAgents() });
  return {
    version: 1,
    enteredUrl: snapshot.url,
    scorecard: card,
    fixList: await generateFixList(card, { model }),
    crawl: { pageRequests: 6, assetRequests: 2, blockedBrowserRequests: 3, skipped: [], notes: [], rendered: snapshot.rendered },
    pages: snapshot.pages.map((p) => ({ url: p.url, kind: p.kind, status: p.status })),
  };
}
const at = (s: Snapshot, fetchedAt: string, change: Partial<Snapshot> = {}): Snapshot => ({ ...s, ...change, fetchedAt });
const flat = (s: string) => s.replace(/\s+/g, " ");
const BEFORE = "2026-10-01T12:00:00.000Z";
const shop = fixtureSnapshot("good-shop");
const AFTER = shop.fetchedAt;

describe("audit content", () => {
  it("every check has an effort group, and only real checks do", () => {
    expect(Object.keys(EFFORT).sort()).toEqual(CHECKS.map((c) => c.id).sort());
  });

  it.each(listFixtures())("%s: every failed or partial check is one finding, in one plan group, ranked as the fix list ranks", async (name) => {
    const r = await record(fixtureSnapshot(name));
    const a = buildAudit(r);
    const open = r.scorecard.checks.filter((c) => c.status === "fail" || c.status === "partial").map((c) => c.id);
    expect(a.findings.map((f) => f.check.id).sort()).toEqual([...open].sort());
    // With template fixes the audit's order is the free report's order (D-30)
    expect(a.findings.map((f) => f.check.id)).toEqual(r.fixList.items.map((f) => f.checkId));
    expect(a.findings.map((f) => f.rank)).toEqual(open.map((_, i) => i + 1));
    expect([...a.plan.quick, ...a.plan.larger].map((f) => f.check.id).sort()).toEqual([...open].sort());
    // Evidence is the scan's own, and never a passing item beside a failure
    for (const f of a.findings) {
      expect(f.evidence.length).toBeGreaterThan(0);
      for (const e of f.evidence) expect(f.check.evidence).toContainEqual(e);
      expect(f.evidence.filter((e) => e.passed === true && !e.summary)).toEqual([]);
    }
  });

  it("ranks by impact, not by the order a model chose, and keeps the model's validated words", async () => {
    const model = RecordedModel.fromFixture("broken-jsonld-shop.faithful.json", { origin: "https://broken-jsonld-shop.example" });
    const r = await record(fixtureSnapshot("broken-jsonld-shop"), model);
    expect(r.fixList.source).not.toBe("template");
    const templated = buildAudit(await record(fixtureSnapshot("broken-jsonld-shop")));
    const reversed = buildAudit({ ...r, fixList: { ...r.fixList, items: [...r.fixList.items].reverse() } });
    expect(reversed.findings.map((f) => f.check.id)).toEqual(templated.findings.map((f) => f.check.id));
    const written = reversed.findings.find((f) => f.fix.source === "llm")!;
    expect(written.why).toBe(written.fix.why);
    expect(templated.findings[0]!.why).toBe(TEMPLATES[templated.findings[0]!.check.id]!.why);
  });
});

describe("audit PDF", () => {
  it.each(listFixtures())("%s: the fixed sections, the score, every finding and every check", async (name) => {
    const r = await record(fixtureSnapshot(name));
    const a = buildAudit(r);
    const text = flat(pdfText(await renderAuditPdf(a)));
    const wanted = [AUDIT_TEXT.summary, ...(a.findings.length ? [AUDIT_TEXT.findings, AUDIT_TEXT.plan, AUDIT_TEXT.quick, AUDIT_TEXT.larger] : []), AUDIT_TEXT.everyCheck, AUDIT_TEXT.method, AUDIT_TEXT.limits];
    let from = 0;
    for (const h of wanted) {
      const i = text.indexOf(h, from);
      expect(i, `${h} after the section before it`).toBeGreaterThanOrEqual(from);
      from = i;
    }
    expect(text).toContain(`${formatScore(r.scorecard.overall)} / 100`);
    for (const c of r.scorecard.checks) expect(text).toContain(`${c.id} ${c.title}`);
    for (const f of a.findings) {
      expect(text).toContain(flat(pdfSafe(f.fix.how)));
      expect(text).toContain(flat(pdfSafe(f.evidence[0]!.detail)));
    }
    for (const p of r.pages) expect(text).toContain(p.url);
    expect(text).not.toContain("What changed since");
    if (!a.findings.length) expect(text).toContain(AUDIT_TEXT.nothingFound);
  });

  it("is the same bytes for the same scan, with branding on every page", async () => {
    const a = buildAudit(await record(fixtureSnapshot("walled-shop")));
    const one = await renderAuditPdf(a);
    expect(Buffer.from(one).equals(Buffer.from(await renderAuditPdf(a)))).toBe(true);
    for (const p of pdfPageTexts(one)) {
      expect(p).toContain(AUDIT_TEXT.tagline);
      expect(p).toContain("Lab Intelligence");
    }
  });

  it("works with the fake model, and says how many suggestions were dropped", async () => {
    const r = await record(fixtureSnapshot("walled-shop"), RecordedModel.fromFixture("walled-shop.invented.json"));
    expect(r.fixList.dropped.total).toBeGreaterThan(0);
    expect(flat(pdfText(await renderAuditPdf(buildAudit(r))))).toContain("dropped because");
  });

  it("warns in the summary when the browser checks could not run", async () => {
    const text = flat(pdfText(await renderAuditPdf(buildAudit(await record({ ...shop, rendered: false })))));
    expect(text).toContain(flat(AUDIT_TEXT.notRendered));
  });

  it("prints a bounded number of evidence items and counts the rest", async () => {
    const r = await record(fixtureSnapshot("walled-shop"));
    const id = buildAudit(r).findings[0]!.check.id;
    const many = Array.from({ length: EVIDENCE_PRINTED + 3 }, (_, i) => ({ detail: `item number ${i + 1};`, passed: false }));
    const text = flat(pdfText(await renderAuditPdf(buildAudit({ ...r, scorecard: { ...r.scorecard, checks: r.scorecard.checks.map((c) => (c.id === id ? { ...c, evidence: many } : c)) } }))));
    expect(text).toContain(`item number ${EVIDENCE_PRINTED};`);
    expect(text).not.toContain(`item number ${EVIDENCE_PRINTED + 1};`);
    expect(text).toContain("3 more items like these are not listed here.");
  });

  it("names the file after the site and the day", () => {
    expect(auditFileName("https://shop.example/", "2026-11-18T10:00:00Z")).toBe("agent-readiness-audit-shop.example-2026-11-18.pdf");
  });
});

describe("re-scan comparison", () => {
  it("fixed, new and still open come from the two scans' own statuses, and so does the score change", async () => {
    const js = fixtureSnapshot("js-only-shop");
    const before = await record(at(shop, BEFORE, { llms: null }));
    const after = await record(at(shop, AFTER, { sitemap: null }));
    const d = diffScans(before, after);
    expect(d.fixed.map((c) => c.checkId)).toEqual(["D1"]);
    expect(d.added.map((c) => c.checkId)).toEqual(["A3"]);
    expect([...d.improved, ...d.worse, ...d.open, ...d.notComparable, ...d.caveats]).toEqual([]);
    expect(d.overall.change).toBeCloseTo(after.scorecard.overall! - before.scorecard.overall!, 5);

    const same = diffScans(await record(at(js, BEFORE)), await record(at(js, AFTER)));
    expect(same.open.length).toBeGreaterThan(0);
    const text = flat(pdfText(await renderAuditPdf(buildAudit(after, before))));
    expect(text).toContain("What changed since Oct 1, 2026");
    expect(text).toContain("Fixed (1) - ");
    expect(text).toContain("[D1]: Fail to Pass");
    expect(text).toContain("New findings (1) - ");
    expect(text).toContain("[A3]: Pass to Fail");
  });

  it("partial steps are better or worse, not fixed or new", async () => {
    const r = await record(at(shop, BEFORE));
    const set = (rec: AuditRecord, fetchedAt: string, st: Record<string, "pass" | "partial" | "fail">): AuditRecord => ({ ...rec, scorecard: { ...rec.scorecard, fetchedAt, checks: rec.scorecard.checks.map((c) => (st[c.id] ? { ...c, status: st[c.id]! } : c)) } });
    const d = diffScans(set(r, BEFORE, { A1: "fail", A3: "partial", C1: "partial", D2: "pass" }), set(r, AFTER, { A1: "partial", A3: "fail", C1: "pass", D2: "partial" }));
    expect([d.improved, d.worse, d.fixed, d.added].map((g) => g.map((c) => c.checkId))).toEqual([["A1"], ["A3"], ["C1"], ["D2"]]);
  });

  it("a check that stopped applying is not called fixed, and the reader is told", async () => {
    const js = fixtureSnapshot("captcha-event");
    const before = await record(at(js, BEFORE));
    const after = await record(at(js, AFTER, { rendered: false }));
    const failedInBrowser = before.scorecard.checks.filter((c) => ["B", "E"].includes(c.category) && ["fail", "partial"].includes(c.status) && after.scorecard.checks.find((x) => x.id === c.id)!.status === "not-applicable");
    expect(failedInBrowser.length).toBeGreaterThan(0);
    const d = diffScans(before, after);
    for (const c of failedInBrowser) {
      expect(d.fixed.map((x) => x.checkId)).not.toContain(c.id);
      expect(d.notComparable.map((x) => x.checkId)).toContain(c.id);
    }
    expect(d.caveats).toEqual(["rendering"]);
    expect(flat(pdfText(await renderAuditPdf(buildAudit(after, before))))).toContain(flat(AUDIT_TEXT.caveat.rendering));
  });

  it("flags changed scoring rules, site type and address", async () => {
    const before = await record(at(shop, BEFORE));
    const after = await record(at(shop, AFTER));
    const weights = { ...after, scorecard: { ...after.scorecard, checks: after.scorecard.checks.map((c) => (c.id === "A1" ? { ...c, weight: c.weight + 1 } : c)) } };
    expect(diffScans(before, weights).caveats).toEqual(["rubric"]);
    expect(diffScans(before, { ...after, scorecard: { ...after.scorecard, siteType: "other" } }).caveats).toEqual(["site-type"]);
    const moved = { ...after, scorecard: { ...after.scorecard, url: "https://new-home.example/" } };
    expect(diffScans(before, moved).caveats).toEqual(["address"]);
  });

  it("refuses different sites, two apps on one host, and scans that are not in order", async () => {
    const a = await record(at(shop, BEFORE));
    const b = await record(at(shop, AFTER));
    const other = await record(fixtureSnapshot("other-site"));
    expect(() => diffScans(other, b)).toThrow(/different sites/);
    const scoped = (r: AuditRecord, path: string): AuditRecord => ({ ...r, crawl: { ...r.crawl, scope: { path, rootStatus: 404 } } });
    expect(sameTarget(scoped(a, "/one/"), scoped(b, "/two/"))).toBe(false);
    expect(() => diffScans(b, a)).toThrow(/not older/);
    expect(() => diffScans(a, a)).toThrow(/not older/);
  });

  it("a score of n/a gives no change", async () => {
    const a = await record(at(shop, BEFORE));
    const b = await record(at(shop, AFTER));
    const d = diffScans({ ...a, scorecard: { ...a.scorecard, overall: null } }, b);
    expect(d.overall.change).toBeNull();
    expect(AUDIT_TEXT.overallChange(d.overall.before, d.overall.after, d.overall.change)).toContain("no change to give");
  });
});

describe("saved scan", () => {
  it.each(listFixtures())("%s: survives being written and read", async (name) => {
    const r = await record(fixtureSnapshot(name));
    expect(parseAuditRecord(JSON.stringify(r))).toEqual(JSON.parse(JSON.stringify(r)));
  });

  it("says what is wrong with a file that is not one", () => {
    expect(() => parseAuditRecord("nope")).toThrow("not a saved scan: the file is not JSON");
    expect(() => parseAuditRecord('{"version":2}')).toThrow(/^not a saved scan: version/);
  });
});
