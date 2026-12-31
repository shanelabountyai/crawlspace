// PRD-09: the ownership questionnaire behind CRAWLSPACE_OWNERSHIP_ENABLED (off by default).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { OWNERSHIP_QUESTIONS, OWNERSHIP_VERSION, summariseOwnership, type OwnershipRecord } from "@/lib/ownership";
import { openDb, type Db } from "@/server/db";
import { HubSpotForms, type HttpPost, type HttpRequest } from "@/server/hubspot";
import { LeadService, scanPdf } from "@/server/lead-service";
import { OWNERSHIP_FLAG, ownershipEnabled, ownershipRequestFrom } from "@/server/ownership";
import { ScanService } from "@/server/scan-service";
import { LeadStore, ScanStore } from "@/server/store";
import { OWNERSHIP_FORM_TEXT } from "@/lib/report/words";
import { pdfText } from "../helpers/pdf-text";
import { fixtureRoutes, SiteServer, testGuard } from "../helpers/site-server";

const dir = mkdtempSync(join(tmpdir(), "cs-own-"));
let n = 0;
const dbs: Db[] = [];
function db(): Db {
  const d = openDb(join(dir, `o${n++}.db`));
  dbs.push(d);
  return d;
}
const answersOf = (...idx: number[]) => Object.fromEntries(OWNERSHIP_QUESTIONS.map((q, i) => [q.id, idx[i]!]));
const W4 = answersOf(3, 2, 2, 1, 2, 2, 1, 2, 1, 1); // 17 of 30 = 56.7 (PRD-09 worked example W4)
const record = (answers = W4): OwnershipRecord => ({ version: OWNERSHIP_VERSION, answers });

describe("the flag (PRD-09 section 8)", () => {
  it("is off unless the variable is exactly 1 (trimmed)", () => {
    expect(OWNERSHIP_FLAG).toBe("CRAWLSPACE_OWNERSHIP_ENABLED");
    expect(ownershipEnabled({})).toBe(false);
    for (const v of ["", "0", "true", "yes", "on", "2"]) expect(ownershipEnabled({ [OWNERSHIP_FLAG]: v }), v).toBe(false);
    expect(ownershipEnabled({ [OWNERSHIP_FLAG]: "1" })).toBe(true);
    expect(ownershipEnabled({ [OWNERSHIP_FLAG]: " 1 " })).toBe(true);
  });
});

describe("ownershipRequestFrom (the scan route's fields)", () => {
  it("flag off: every ownership field is ignored, complete or not", () => {
    expect(ownershipRequestFrom(false, { ownership: W4 })).toEqual({ ok: true });
    expect(ownershipRequestFrom(false, { ownership: "yes", answers: W4 })).toEqual({ ok: true });
    expect(ownershipRequestFrom(false, { ownership: { owner: 9 } })).toEqual({ ok: true });
  });
  it("flag on, unticked: ignored", () => {
    expect(ownershipRequestFrom(true, {})).toEqual({ ok: true });
    expect(ownershipRequestFrom(true, { ownership: null })).toEqual({ ok: true });
    expect(ownershipRequestFrom(true, { ownership: "no", answers: W4 })).toEqual({ ok: true });
  });
  it("flag on, ticked: JSON object or the form value 'yes' with every answer → a record of this version", () => {
    expect(ownershipRequestFrom(true, { ownership: W4 })).toEqual({ ok: true, record: record() });
    const form = Object.fromEntries(Object.entries(W4).map(([k, v]) => [k, String(v)]));
    expect(ownershipRequestFrom(true, { ownership: "yes", answers: form })).toEqual({ ok: true, record: record() });
  });
  it("flag on, ticked but incomplete or out of range → the fixed sentence", () => {
    expect(ownershipRequestFrom(true, { ownership: { owner: 1 } })).toEqual({ ok: false, error: OWNERSHIP_FORM_TEXT.incomplete });
    expect(ownershipRequestFrom(true, { ownership: "yes", answers: {} })).toEqual({ ok: false, error: OWNERSHIP_FORM_TEXT.incomplete });
    expect(ownershipRequestFrom(true, { ownership: [1, 2, 3] })).toEqual({ ok: false, error: OWNERSHIP_FORM_TEXT.incomplete });
  });
});

describe("through the scan service and the store", () => {
  let srv: SiteServer;
  let site: string;
  beforeAll(async () => {
    srv = await new SiteServer().start();
    site = srv.site("goodshop.test", fixtureRoutes("good-shop", `http://goodshop.test:${srv.port}`));
  });
  afterAll(async () => {
    await srv.stop();
    for (const d of dbs) await d.$disconnect();
  });

  async function scan(svc: ScanService, opts: Parameters<ScanService["submit"]>[1] = {}, url = `${site}/`) {
    const r = await svc.submit(url, opts);
    if (!r.ok) throw new Error(r.error);
    await svc.idle();
    return r.id;
  }

  it("answered: stored inside the crawl JSON with the scan only; the score is the same as an unanswered scan; the view (flag on) has the summary", async () => {
    const d = db();
    const svc = new ScanService(new ScanStore(d), { crawl: { guard: testGuard } });
    const plainId = await scan(svc);
    const ownId = await scan(svc, { ownership: record() });
    const on = new ScanStore(d, undefined, { ownership: true });
    const plain = (await on.get(plainId))!;
    const own = (await on.get(ownId))!;
    expect(own.status).toBe("done");
    expect(plain.report!.ownership).toBeUndefined();
    expect(own.report!.overall).toBe(plain.report!.overall);
    expect(own.report!.scorecard.categories).toEqual(plain.report!.scorecard.categories);
    // ids, statuses and weights; not the evidence text, which holds measured timings such as F1's TTFB (review should-fix)
    const shape = (checks: { id: string; status: string; weight: number }[]) => checks.map((c) => ({ id: c.id, status: c.status, weight: c.weight }));
    expect(shape(own.report!.scorecard.checks)).toEqual(shape(plain.report!.scorecard.checks));
    expect(own.report!.ownership).toEqual(summariseOwnership(record(), own.report!.overall));
    // the per-question answers are not in the public view, only in the PDF
    expect(JSON.stringify(own)).not.toContain('"answers"');
    expect(own.report!.crawl).not.toHaveProperty("ownership");
    const row = await d.report.findUnique({ where: { scanId: ownId } });
    expect(JSON.parse(row!.crawl).ownership).toEqual(record());
    const plainRow = await d.report.findUnique({ where: { scanId: plainId } });
    expect(JSON.parse(plainRow!.crawl)).not.toHaveProperty("ownership");
    expect(await on.ownershipRecord(ownId)).toEqual(record());
  }, 60_000);

  it("flag off (the default store): a stored answer set is not shown, not served and not in the crawl summary", async () => {
    const d = db();
    const svc = new ScanService(new ScanStore(d), { crawl: { guard: testGuard } });
    const id = await scan(svc, { ownership: record() });
    const off = (await new ScanStore(d).get(id))!;
    expect(off.report).not.toHaveProperty("ownership");
    expect(off.report!.crawl).not.toHaveProperty("ownership");
    expect(await new ScanStore(d).ownershipRecord(id)).toBeNull();
  }, 60_000);

  it("retention empties the answers with the rest of the report", async () => {
    const d = db();
    const s = new ScanStore(d, undefined, { ownership: true });
    const id = await scan(new ScanService(s, { crawl: { guard: testGuard } }), { ownership: record() });
    expect(await s.pruneReports(new Date(Date.now() + 1000))).toBe(1);
    const row = await d.report.findUnique({ where: { scanId: id } });
    expect(row!.crawl).toBe("");
    expect((await s.get(id))!.expired).toBe(true);
    expect(await s.ownershipRecord(id)).toBeNull();
  }, 60_000);

  it("same-address reuse (D-129) never hands an answered scan to an unanswered submit, or one visitor's answers to different answers", async () => {
    const svc = new ScanService(new ScanStore(db()), { crawl: { guard: testGuard }, limits: { reuseWindowMs: 600_000 } });
    const url = `${site}/?reuse=1`;
    const a = await scan(svc, {}, url);
    const b = await scan(svc, { ownership: record() }, url);
    const c = await scan(svc, { ownership: record() }, url);
    const d2 = await scan(svc, { ownership: record(answersOf(0, 0, 0, 0, 0, 0, 0, 0, 0, 0)) }, url);
    const e = await scan(svc, {}, url);
    expect(b).not.toBe(a);
    expect(c).toBe(b); // same address, same answers: same report
    expect(d2).not.toBe(b);
    expect(e).toBe(a);
  }, 120_000);

  it("the PDF (flag on) adds the section with every answer; the gate's HubSpot body gains the fields only with answers", async () => {
    const d = db();
    const scans = new ScanStore(d, undefined, { ownership: true });
    const svc = new ScanService(scans, { crawl: { guard: testGuard } });
    const plainId = await scan(svc);
    const ownId = await scan(svc, { ownership: record() });

    const text = await pdfText((await scanPdf(scans, ownId))!.bytes);
    expect(text).toContain("Who owns agent readiness");
    expect(text).toContain("56.7");
    for (const q of OWNERSHIP_QUESTIONS) expect(text).toContain(q.prompt.slice(0, 30));
    // each answer and the option one step up (W4: question 1 answered 3, question 4 answered 1)
    expect(text.match(/Your answer:/g)?.length).toBe(10);
    expect(text.match(/One step up the list:/g)?.length).toBe(10);
    expect(text).toContain("This is the highest answer on the list.");
    expect(text).toContain(OWNERSHIP_QUESTIONS[3]!.options[2]!.label.slice(0, 25));
    const plainText = await pdfText((await scanPdf(scans, plainId))!.bytes);
    expect(plainText).not.toContain("Who owns agent readiness");

    const calls: HttpRequest[] = [];
    const http: HttpPost = async (req) => {
      calls.push(req);
      return { status: 200 };
    };
    const leads = new LeadService(scans, new LeadStore(d), new HubSpotForms("123", "guid", http));
    expect((await leads.requestPdf(plainId, "a@co.example", "https://x.example/scans/a", { consent: true })).ok).toBe(true);
    expect((await leads.requestPdf(ownId, "b@co.example", "https://x.example/scans/b", { consent: true })).ok).toBe(true);
    // without answers: the exact body the gate sent before PRD-09
    expect(calls[0]!.body).toBe(
      JSON.stringify({ fields: [{ objectTypeId: "0-1", name: "email", value: "a@co.example" }], context: { pageUri: "https://x.example/scans/a", pageName: `Crawlspace report: ${site}/` } }),
    );
    const sent = JSON.parse(calls[1]!.body) as { fields: { name: string; value: string }[] };
    expect(sent.fields.map((f) => f.name)).toEqual([
      "email",
      "crawlspace_ownership_score",
      "crawlspace_ownership_band",
      "crawlspace_technical_score",
      "crawlspace_combined_score",
      "crawlspace_combined_band",
      "crawlspace_ownership_answers",
    ]);
    expect(sent.fields[1]!.value).toBe("56.7");

    // no consent tick: nothing is sent at all, answers or not (PRD-03 requirement 5)
    await leads.requestPdf(ownId, "c@co.example", "https://x.example/scans/b");
    expect(calls).toHaveLength(2);
  }, 120_000);

  it("HubSpot refuses the questionnaire's fields (HTTP 4xx): the email is sent once more on its own; not on a 5xx, and never for a scan without answers (D-229)", async () => {
    const d = db();
    const scans = new ScanStore(d, undefined, { ownership: true });
    const svc = new ScanService(scans, { crawl: { guard: testGuard } });
    const plainId = await scan(svc);
    const ownId = await scan(svc, { ownership: record() });
    const calls: HttpRequest[] = [];
    let refuse = 400;
    // refuses any body that carries a crawlspace_ field, as a form without those properties might
    const http: HttpPost = async (req) => {
      calls.push(req);
      return { status: req.body.includes("crawlspace_") ? refuse : 200 };
    };
    const leads = new LeadService(scans, new LeadStore(d), new HubSpotForms("123", "guid", http));
    const first = await leads.requestPdf(ownId, "a@co.example", "https://x.example/scans/a", { consent: true });
    expect(first.ok && first.lead.hubspotStatus).toBe("sent");
    expect(calls).toHaveLength(2);
    expect(calls[0]!.body).toContain("crawlspace_ownership_answers");
    expect(JSON.parse(calls[1]!.body).fields).toEqual([{ objectTypeId: "0-1", name: "email", value: "a@co.example" }]);

    // a 5xx says nothing about the fields: one call, recorded as failed, as before
    refuse = 503;
    const second = await leads.requestPdf(ownId, "b@co.example", "https://x.example/scans/a", { consent: true });
    expect(second.ok && second.lead.hubspotStatus).toBe("failed");
    expect(calls).toHaveLength(3);

    // a scan without answers that HubSpot refuses is not retried: there is nothing to leave out
    const all400 = new LeadService(scans, new LeadStore(d), new HubSpotForms("123", "guid", async (req) => (calls.push(req), { status: 400 })));
    const third = await all400.requestPdf(plainId, "c@co.example", "https://x.example/scans/p", { consent: true });
    expect(third.ok && third.lead.hubspotStatus).toBe("failed");
    expect(calls).toHaveLength(4);
  }, 120_000);

  it("flag off: the gate sends exactly the pre-PRD-09 body for an answered scan, and its PDF has no section", async () => {
    const d = db();
    const scans = new ScanStore(d); // flag off
    const id = await scan(new ScanService(scans, { crawl: { guard: testGuard } }), { ownership: record() });
    const calls: HttpRequest[] = [];
    const leads = new LeadService(scans, new LeadStore(d), new HubSpotForms("123", "guid", async (req) => (calls.push(req), { status: 200 })));
    expect((await leads.requestPdf(id, "a@co.example", "https://x.example/s", { consent: true })).ok).toBe(true);
    expect(JSON.parse(calls[0]!.body).fields).toEqual([{ objectTypeId: "0-1", name: "email", value: "a@co.example" }]);
    expect(await pdfText((await scanPdf(scans, id))!.bytes)).not.toContain("Who owns agent readiness");
  }, 60_000);
});
