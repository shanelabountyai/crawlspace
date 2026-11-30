import { afterAll, describe, expect, it } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fixtureAgents, fixtureSnapshot } from "@/lib/fixtures";
import { generateFixList } from "@/lib/fixlist";
import { scanSnapshot } from "@/lib/scan";
import { openDb, type Db } from "@/server/db";
import { HubSpotForms, type HttpPost, type HttpRequest } from "@/server/hubspot";
import { LEADS_PER_SCAN_PER_HOUR, LeadService, normaliseEmail, scanPdf } from "@/server/lead-service";
import { PDF_PER_CLIENT_PER_HOUR, PDF_PER_HOUR_TOTAL, PDF_PER_SCAN_PER_HOUR } from "@/server/limits";
import { resolvePdfLimits } from "@/server/scan-service";
import { LeadStore, listScans, ScanStore } from "@/server/store";
import { pdfText } from "../helpers/pdf-text";

const dir = mkdtempSync(join(tmpdir(), "cs-leads-"));
const opened: Db[] = [];
let n = 0;
function fresh() {
  const db = openDb(join(dir, `l${n++}.db`));
  opened.push(db);
  return { db, scans: new ScanStore(db), leads: new LeadStore(db) };
}
afterAll(async () => {
  for (const db of opened) await db.$disconnect();
});

async function doneScan(scans: ScanStore, fixture = "js-only-shop") {
  const card = scanSnapshot(fixtureSnapshot(fixture), { agents: fixtureAgents() });
  const id = await scans.create(card.url);
  await scans.markRunning(id);
  await scans.markDone(id, card, await generateFixList(card), { pageRequests: 4, assetRequests: 1, blockedBrowserRequests: 0, skipped: [], notes: [] });
  return { id, card };
}

/** A mock HubSpot transport: records every request, answers with the given status or throws. */
function mockHttp(answer: number | Error | "hang") {
  const calls: HttpRequest[] = [];
  const http: HttpPost = async (req) => {
    calls.push(req);
    if (answer === "hang")
      return new Promise((_, reject) => req.signal.addEventListener("abort", () => reject(Object.assign(new Error("timeout"), { name: "TimeoutError" }))));
    if (answer instanceof Error) throw answer;
    return { status: answer };
  };
  return { http, calls };
}

describe("email validation (D-38)", () => {
  it.each(["you@company.com", "  First.Last+tag@Sub.Example.CO.uk ", "a@b.io"])("accepts %s", (e) => {
    expect(normaliseEmail(e)).not.toBeNull();
  });
  it.each(["", "   ", "no-at-sign", "a@b", "a@@b.com", "a b@c.com", "<a@b.com>", "a@-b.com", `${"x".repeat(250)}@b.com`, 42, null, undefined, ["a@b.com"]])("refuses %j", (e) => {
    expect(normaliseEmail(e)).toBeNull();
  });
  it("lower-cases the domain only", () => {
    expect(normaliseEmail(" Ann.Lee@Example.COM ")).toBe("Ann.Lee@example.com");
  });
});

describe("PDF gate and local lead storage (D-35, D-36, D-38)", () => {
  it("a valid email on a finished scan stores the lead and returns the branded PDF; HubSpot off by default", async () => {
    const { scans, leads } = fresh();
    const { id, card } = await doneScan(scans);
    const svc = new LeadService(scans, leads, null);
    expect(svc.hubspotEnabled).toBe(false);
    const r = await svc.requestPdf(id, "buyer@shop.example", `http://localhost/scans/${id}`);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.lead).toMatchObject({ scanId: id, email: "buyer@shop.example", hubspotStatus: "off", hubspotError: null, scanUrl: card.url });
    expect(r.pdf.fileName).toBe("crawlspace-js-only-shop.example-2026-11-01.pdf");
    const text = pdfText(r.pdf.bytes);
    expect(text).toContain("Crawlspace · by Lab Intelligence");
    expect(text).toContain(card.url);
    expect(await leads.list()).toHaveLength(1);
  });

  it("refuses a bad email, an unknown scan and an unfinished scan without storing anything", async () => {
    const { scans, leads } = fresh();
    const { id } = await doneScan(scans);
    const queued = await scans.create("https://queued.example/");
    const svc = new LeadService(scans, leads, null);
    expect(await svc.requestPdf(id, "nope", "")).toMatchObject({ ok: false, status: 400 });
    expect(await svc.requestPdf("AAAAAAAAAAAAAAAA", "a@b.com", "")).toMatchObject({ ok: false, status: 404 });
    expect(await svc.requestPdf("../../etc", "a@b.com", "")).toMatchObject({ ok: false, status: 404 });
    expect(await svc.requestPdf(queued, "a@b.com", "")).toMatchObject({ ok: false, status: 409 });
    expect(await leads.list()).toHaveLength(0);
  });

  it(`allows ${LEADS_PER_SCAN_PER_HOUR} gate submissions per scan per hour, then 429; the window slides`, async () => {
    const { db, scans } = fresh();
    const { id } = await doneScan(scans);
    let now = new Date("2026-11-18T10:00:00Z");
    const svc = new LeadService(scans, new LeadStore(db, () => now), null, () => now);
    for (let i = 0; i < LEADS_PER_SCAN_PER_HOUR; i++) expect((await svc.requestPdf(id, `p${i}@x.example`, "")).ok).toBe(true);
    expect(await svc.requestPdf(id, "late@x.example", "")).toMatchObject({ ok: false, status: 429 });
    now = new Date("2026-11-18T11:00:01Z");
    expect((await svc.requestPdf(id, "later@x.example", "")).ok).toBe(true);
  });

  it("deleting a scan deletes its leads (cascade) and the operator list counts leads per scan", async () => {
    const { db, scans, leads } = fresh();
    const a = await doneScan(scans);
    const b = await doneScan(scans, "good-event");
    const svc = new LeadService(scans, leads, null);
    await svc.requestPdf(a.id, "one@x.example", "");
    await svc.requestPdf(a.id, "two@x.example", "");
    const list = await listScans(db);
    expect(Object.fromEntries(list.map((s) => [s.id, s.leadCount]))).toEqual({ [a.id]: 2, [b.id]: 0 });
    expect(list.find((s) => s.id === b.id)!.categories).toEqual(b.card.categories);
    await db.scan.delete({ where: { id: a.id } });
    expect(await leads.list()).toHaveLength(0);
  });

  it("scanPdf is null for unknown or unfinished scans", async () => {
    const { scans } = fresh();
    expect(await scanPdf(scans, "AAAAAAAAAAAAAAAA")).toBeNull();
    expect(await scanPdf(scans, await scans.create("https://q.example/"))).toBeNull();
  });
});

describe("HubSpot submission through the gate (mocked HTTP only, D-36)", () => {
  it("flag on + 200 → the lead is marked sent, with the documented Forms payload", async () => {
    const { scans, leads } = fresh();
    const { id, card } = await doneScan(scans);
    const m = mockHttp(200);
    const svc = new LeadService(scans, leads, new HubSpotForms("123456", "abc-guid", m.http));
    const r = await svc.requestPdf(id, "lead@co.example", "https://crawlspace.example/scans/x", { consent: true }); // the tick (PRD-03 requirement 5)
    expect(r.ok && r.lead.hubspotStatus).toBe("sent");
    expect(m.calls).toHaveLength(1);
    expect(m.calls[0]!.url).toBe("https://api.hsforms.com/submissions/v3/integration/submit/123456/abc-guid");
    expect(m.calls[0]!.method).toBe("POST");
    expect(JSON.parse(m.calls[0]!.body)).toEqual({
      fields: [{ objectTypeId: "0-1", name: "email", value: "lead@co.example" }],
      context: { pageUri: "https://crawlspace.example/scans/x", pageName: `Crawlspace report: ${card.url}` },
    });
    expect((await leads.list())[0]!.hubspotStatus).toBe("sent");
  });

  it.each([
    [400, "HubSpot answered HTTP 400"],
    [new Error("ECONNRESET"), "could not reach HubSpot"],
    ["hang", "HubSpot did not answer in time"],
  ] as const)("HubSpot failure (%s) is recorded on the lead and the PDF is still served", async (answer, error) => {
    const { scans, leads } = fresh();
    const { id } = await doneScan(scans);
    const m = mockHttp(answer);
    const svc = new LeadService(scans, leads, new HubSpotForms("1", "g", m.http, 50));
    const r = await svc.requestPdf(id, "lead@co.example", "", { consent: true }); // the tick (PRD-03 requirement 5)
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.lead).toMatchObject({ hubspotStatus: "failed", hubspotError: error });
    expect(r.pdf.bytes.length).toBeGreaterThan(1000);
    expect((await leads.list())[0]).toMatchObject({ hubspotStatus: "failed", hubspotError: error });
  });
});

// PRD-03 requirement 4 (acceptance 5; NEXT item 4; review 2026-11-20, SEC-6): the gate's limits hold under concurrency and per client.
describe("PDF gate limits (PRD-03 requirement 4)", () => {
  it("the numbers are Shane's (D-127): 10 per scan, 5 per client, 50 in total, per hour; production is wired to them", () => {
    expect([PDF_PER_SCAN_PER_HOUR, PDF_PER_CLIENT_PER_HOUR, PDF_PER_HOUR_TOTAL]).toEqual([10, 5, 50]);
    expect(LEADS_PER_SCAN_PER_HOUR).toBe(PDF_PER_SCAN_PER_HOUR);
    expect(resolvePdfLimits()).toEqual({ perScanPerHour: 10, perClientPerHour: 5, totalPerHour: 50 });
  });

  it("acceptance 5: 20 concurrent posts on one scan → never more than the per-scan limit stored", async () => {
    const { scans, leads } = fresh();
    const { id } = await doneScan(scans);
    const svc = new LeadService(scans, leads, null);
    const results = await Promise.all(Array.from({ length: 20 }, (_, i) => svc.requestPdf(id, `p${i}@x.example`, "", { client: `198.51.100.${i}` })));
    expect(results.filter((r) => r.ok)).toHaveLength(LEADS_PER_SCAN_PER_HOUR);
    expect(results.filter((r) => !r.ok && r.status === 429)).toHaveLength(20 - LEADS_PER_SCAN_PER_HOUR);
    expect(await leads.list()).toHaveLength(LEADS_PER_SCAN_PER_HOUR);
  });

  it("two services on one database file (two requests in flight) still store no more than the limit", async () => {
    const { db, scans, leads } = fresh();
    const { id } = await doneScan(scans);
    const a = new LeadService(scans, leads, null);
    const b = new LeadService(scans, new LeadStore(db), null);
    const results = await Promise.all(Array.from({ length: 30 }, (_, i) => (i % 2 ? a : b).requestPdf(id, `q${i}@x.example`, "")));
    expect(results.filter((r) => r.ok)).toHaveLength(LEADS_PER_SCAN_PER_HOUR);
    expect(await leads.list()).toHaveLength(LEADS_PER_SCAN_PER_HOUR);
  });

  it("per client: 5 an hour over all scans, then 429 with its own sentence; another client is not affected; the window slides", async () => {
    const { db, scans } = fresh();
    const one = await doneScan(scans);
    const two = await doneScan(scans, "good-event");
    let now = new Date("2026-11-30T10:00:00Z");
    const svc = new LeadService(scans, new LeadStore(db, () => now), null, () => now, { perClientPerHour: 5 });
    for (let i = 0; i < 5; i++) expect((await svc.requestPdf(i % 2 ? one.id : two.id, `a${i}@x.example`, "", { client: "203.0.113.7" })).ok).toBe(true);
    expect(await svc.requestPdf(one.id, "a5@x.example", "", { client: "203.0.113.7" })).toEqual({ ok: false, status: 429, error: "too many download requests; try again later" });
    expect((await svc.requestPdf(one.id, "b@x.example", "", { client: "198.51.100.9" })).ok).toBe(true);
    now = new Date("2026-11-30T11:00:01Z");
    expect((await svc.requestPdf(one.id, "a6@x.example", "", { client: "203.0.113.7" })).ok).toBe(true);
  });

  it("per client holds for posts that arrive together, and with no client given everyone shares one bucket", async () => {
    const { scans, leads } = fresh();
    const { id } = await doneScan(scans);
    const svc = new LeadService(scans, leads, null, undefined, { perClientPerHour: 5, perScanPerHour: 1000 });
    const together = await Promise.all(Array.from({ length: 20 }, (_, i) => svc.requestPdf(id, `t${i}@x.example`, "", { client: "2001:db8:1:2::/64" })));
    expect(together.filter((r) => r.ok)).toHaveLength(5);
    const shared = await Promise.all(Array.from({ length: 8 }, (_, i) => svc.requestPdf(id, `s${i}@x.example`, "")));
    expect(shared.filter((r) => r.ok)).toHaveLength(5);
    expect(await leads.list()).toHaveLength(10);
  });

  it("in total: 50 an hour from all clients together", async () => {
    const { scans, leads } = fresh();
    const { id } = await doneScan(scans);
    const svc = new LeadService(scans, leads, null, undefined, { perClientPerHour: 5, perScanPerHour: 1000, totalPerHour: 50 });
    const results = await Promise.all(Array.from({ length: 60 }, (_, i) => svc.requestPdf(id, `g${i}@x.example`, "", { client: `198.51.100.${i}` })));
    expect(results.filter((r) => r.ok)).toHaveLength(50);
    expect(results.find((r) => !r.ok)).toEqual({ ok: false, status: 429, error: "too many download requests; try again later" });
    expect(await leads.list(1000)).toHaveLength(50);
  });

  it("a refused request costs the client nothing: bad email, unknown scan, unfinished scan, per-scan limit reached", async () => {
    const { scans, leads } = fresh();
    const full = await doneScan(scans);
    const other = await doneScan(scans, "good-event");
    const queued = await scans.create("https://queued.example/");
    const svc = new LeadService(scans, leads, null, undefined, { perClientPerHour: 1, perScanPerHour: 1 });
    expect((await svc.requestPdf(full.id, "first@x.example", "", { client: "someone-else" })).ok).toBe(true);
    const me = { client: "203.0.113.7" };
    expect(await svc.requestPdf(full.id, "nope", "", me)).toMatchObject({ ok: false, status: 400 });
    expect(await svc.requestPdf("AAAAAAAAAAAAAAAA", "a@b.com", "", me)).toMatchObject({ ok: false, status: 404 });
    expect(await svc.requestPdf(queued, "a@b.com", "", me)).toMatchObject({ ok: false, status: 409 });
    expect(await svc.requestPdf(full.id, "a@b.com", "", me)).toEqual({ ok: false, status: 429, error: "too many download requests for this report; try again later" });
    expect((await svc.requestPdf(other.id, "a@b.com", "", me)).ok).toBe(true);
    expect(await svc.requestPdf(other.id, "again@b.com", "", me)).toMatchObject({ ok: false, status: 429 });
  });

  it("POST /api/scans/[id]/pdf counts each request under its client address (hops set)", async () => {
    const savedDb = process.env.DATABASE_FILE;
    const savedHops = process.env.CRAWLSPACE_TRUSTED_PROXY_HOPS;
    const keys = [Symbol.for("crawlspace.scanService"), Symbol.for("crawlspace.leadService")];
    process.env.DATABASE_FILE = join(dir, "pdf-route", "crawlspace.db");
    process.env.CRAWLSPACE_TRUSTED_PROXY_HOPS = "1";
    for (const k of keys) delete (globalThis as Record<symbol, unknown>)[k];
    try {
      const { getScanService } = await import("@/server/scan-service");
      const { id } = await doneScan((await getScanService()).store);
      const { POST } = await import("@/app/api/scans/[id]/pdf/route");
      const post = (email: string, xff: string) =>
        POST(new Request(`http://app.local/api/scans/${id}/pdf`, { method: "POST", headers: { host: "app.local", "content-type": "application/json", "x-forwarded-for": xff }, body: JSON.stringify({ email }) }), { params: Promise.resolve({ id }) });
      for (let i = 0; i < PDF_PER_CLIENT_PER_HOUR; i++) expect((await post(`r${i}@x.example`, "9.9.9.9, 203.0.113.7")).status).toBe(200);
      const refused = await post("r5@x.example", "8.8.8.8, 203.0.113.7");
      expect(refused.status).toBe(429);
      expect(await refused.json()).toEqual({ error: "too many download requests; try again later" });
      expect((await post("other@x.example", "203.0.113.7, 198.51.100.9")).status).toBe(200);
    } finally {
      for (const k of keys) delete (globalThis as Record<symbol, unknown>)[k];
      if (savedDb === undefined) delete process.env.DATABASE_FILE;
      else process.env.DATABASE_FILE = savedDb;
      if (savedHops === undefined) delete process.env.CRAWLSPACE_TRUSTED_PROXY_HOPS;
      else process.env.CRAWLSPACE_TRUSTED_PROXY_HOPS = savedHops;
    }
  });
});
