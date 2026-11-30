import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fixtureAgents, fixtureSnapshot } from "@/lib/fixtures";
import { generateFixList } from "@/lib/fixlist";
import { scanSnapshot } from "@/lib/scan";
import { INJECT_KEY } from "@/server/crawl-options";
import { openDb, type Db } from "@/server/db";
import { hubspotFromEnv, HubSpotForms, type HttpPost } from "@/server/hubspot";
import { LeadService } from "@/server/lead-service";
import { LeadStore, ScanStore } from "@/server/store";

const never: HttpPost = vi.fn(async () => {
  throw new Error("must not be called");
});

describe("HubSpot flag (D-05, D-36): off by default", () => {
  it.each([
    [{}],
    [{ HUBSPOT_PORTAL_ID: "1", HUBSPOT_FORM_GUID: "g" }],
    [{ CRAWLSPACE_HUBSPOT_ENABLED: "0", HUBSPOT_PORTAL_ID: "1", HUBSPOT_FORM_GUID: "g" }],
    [{ CRAWLSPACE_HUBSPOT_ENABLED: "true", HUBSPOT_PORTAL_ID: "1", HUBSPOT_FORM_GUID: "g" }],
    [{ CRAWLSPACE_HUBSPOT_ENABLED: "1" }],
    [{ CRAWLSPACE_HUBSPOT_ENABLED: "1", HUBSPOT_PORTAL_ID: "1" }],
    [{ CRAWLSPACE_HUBSPOT_ENABLED: "1", HUBSPOT_PORTAL_ID: " ", HUBSPOT_FORM_GUID: "g" }],
  ])("%j → no HubSpot", (env) => {
    expect(hubspotFromEnv(env as unknown as NodeJS.ProcessEnv, never)).toBeNull();
    expect(never).not.toHaveBeenCalled();
  });

  it("enabled only with flag 1 + portal + form", () => {
    expect(hubspotFromEnv({ CRAWLSPACE_HUBSPOT_ENABLED: "1", HUBSPOT_PORTAL_ID: "123", HUBSPOT_FORM_GUID: "abc" } as unknown as NodeJS.ProcessEnv, never)).toBeInstanceOf(HubSpotForms);
  });

  it("the test environment has no HubSpot configured", () => {
    expect(hubspotFromEnv()).toBeNull();
  });

  it("encodes the portal and form into the path", () => {
    expect(new HubSpotForms("12/3", "a b", never).url).toBe("https://api.hsforms.com/submissions/v3/integration/submit/12%2F3/a%20b");
  });

  it("any 2xx counts as sent; never throws", async () => {
    expect(await new HubSpotForms("1", "g", async () => ({ status: 204 })).submit("a@b.co", { pageUri: "", pageName: "" })).toEqual({ status: "sent" });
    expect(await new HubSpotForms("1", "g", async () => ({ status: 500 })).submit("a@b.co", { pageUri: "", pageName: "" })).toEqual({ status: "failed", error: "HubSpot answered HTTP 500" });
  });
});

// PRD-03 requirement 5 (acceptance 6; owner decision 5, D-127): HubSpot only after the visitor ticks the box.
describe("HubSpot only with consent (PRD-03 requirement 5)", () => {
  const dir = mkdtempSync(join(tmpdir(), "cs-consent-"));
  const opened: Db[] = [];
  afterAll(async () => {
    for (const db of opened) await db.$disconnect();
  });
  let n = 0;
  async function gate(http: HttpPost) {
    const db = openDb(join(dir, `c${n++}.db`));
    opened.push(db);
    const scans = new ScanStore(db);
    const leads = new LeadStore(db);
    const card = scanSnapshot(fixtureSnapshot("good-shop"), { agents: fixtureAgents() });
    const id = await scans.create(card.url);
    await scans.markDone(id, card, await generateFixList(card), { pageRequests: 1, assetRequests: 0, blockedBrowserRequests: 0, skipped: [], notes: [] });
    return { id, leads, svc: new LeadService(scans, leads, new HubSpotForms("123", "guid", http)) };
  }

  it.each([[undefined], [{}], [{ consent: false }], [{ consent: "yes" }], [{ consent: 1 }], [{ consent: "true" }], [{ consent: null }]])(
    "acceptance 6: HubSpot on, options %j → no HubSpot call; the PDF downloads and the lead is stored locally only",
    async (opts) => {
      const http = vi.fn<HttpPost>(async () => ({ status: 200 }));
      const { id, leads, svc } = await gate(http);
      const r = await svc.requestPdf(id, "quiet@x.example", "https://app.example/scans/x", opts as never);
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(http).not.toHaveBeenCalled();
      expect(r.pdf.bytes.length).toBeGreaterThan(1000);
      expect(r.lead).toMatchObject({ email: "quiet@x.example", hubspotStatus: "no-consent", hubspotError: null });
      expect(await leads.list()).toMatchObject([{ email: "quiet@x.example", hubspotStatus: "no-consent" }]);
    },
  );

  it("with the tick (consent: true) the lead is submitted once and marked sent", async () => {
    const http = vi.fn<HttpPost>(async () => ({ status: 200 }));
    const { id, leads, svc } = await gate(http);
    const r = await svc.requestPdf(id, "yes@x.example", "https://app.example/scans/x", { consent: true });
    expect(r.ok && r.lead.hubspotStatus).toBe("sent");
    expect(http).toHaveBeenCalledTimes(1);
    expect((await leads.list())[0]!.hubspotStatus).toBe("sent");
  });

  it("HubSpot off (the default): a tick changes nothing; the lead is stored with status off", async () => {
    const db = openDb(join(dir, `c${n++}.db`));
    opened.push(db);
    const scans = new ScanStore(db);
    const card = scanSnapshot(fixtureSnapshot("good-shop"), { agents: fixtureAgents() });
    const id = await scans.create(card.url);
    await scans.markDone(id, card, await generateFixList(card), { pageRequests: 1, assetRequests: 0, blockedBrowserRequests: 0, skipped: [], notes: [] });
    const r = await new LeadService(scans, new LeadStore(db), null).requestPdf(id, "a@x.example", "", { consent: true });
    expect(r.ok && r.lead.hubspotStatus).toBe("off");
  });

  describe("the route reads the tick strictly", () => {
    const keys = [Symbol.for("crawlspace.scanService"), Symbol.for("crawlspace.leadService")];
    const saved = { ...process.env };
    const calls: string[] = [];
    const realFetch = globalThis.fetch;
    let id = "";
    let POST: (req: Request, ctx: { params: Promise<{ id: string }> }) => Promise<Response>;
    beforeAll(async () => {
      process.env.DATABASE_FILE = join(dir, "route", "crawlspace.db");
      process.env.CRAWLSPACE_HUBSPOT_ENABLED = "1";
      process.env.HUBSPOT_PORTAL_ID = "000";
      process.env.HUBSPOT_FORM_GUID = "test-guid";
      for (const k of keys) delete (globalThis as Record<symbol, unknown>)[k];
      // Nine downloads from one address in this block: more than a client's 5 an hour, which is not what is tested here
      (globalThis as Record<symbol, unknown>)[INJECT_KEY] = { model: null, pdfLimits: { perScanPerHour: 100, perClientPerHour: 100 } };
      // The only way out of the process here is global fetch (hubspot.ts): replaced, so nothing is ever sent.
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        calls.push(String(input));
        return new Response(null, { status: 200 });
      }) as typeof fetch;
      const { getScanService } = await import("@/server/scan-service");
      const store = (await getScanService()).store;
      const card = scanSnapshot(fixtureSnapshot("good-shop"), { agents: fixtureAgents() });
      id = await store.create(card.url);
      await store.markDone(id, card, await generateFixList(card), { pageRequests: 1, assetRequests: 0, blockedBrowserRequests: 0, skipped: [], notes: [] });
      ({ POST } = await import("@/app/api/scans/[id]/pdf/route"));
    });
    afterAll(() => {
      globalThis.fetch = realFetch;
      delete (globalThis as Record<symbol, unknown>)[INJECT_KEY];
      for (const k of keys) delete (globalThis as Record<symbol, unknown>)[k];
      for (const k of ["DATABASE_FILE", "CRAWLSPACE_HUBSPOT_ENABLED", "HUBSPOT_PORTAL_ID", "HUBSPOT_FORM_GUID"]) {
        if (saved[k] === undefined) delete process.env[k];
        else process.env[k] = saved[k];
      }
    });
    const send = (body: string, type: string) => POST(new Request(`http://app.local/api/scans/${id}/pdf`, { method: "POST", headers: { host: "app.local", "content-type": type }, body }), { params: Promise.resolve({ id }) });

    it.each([
      ['{"email":"a@x.example"}', "application/json"],
      ['{"email":"a@x.example","consent":false}', "application/json"],
      ['{"email":"a@x.example","consent":"true"}', "application/json"],
      ['{"email":"a@x.example","consent":1}', "application/json"],
      ["email=a%40x.example", "application/x-www-form-urlencoded"],
      ["email=a%40x.example&consent=", "application/x-www-form-urlencoded"],
      ["email=a%40x.example&consent=no", "application/x-www-form-urlencoded"],
    ])("%s → PDF, no HubSpot call", async (body, type) => {
      calls.length = 0;
      const res = await send(body, type);
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toBe("application/pdf");
      expect(calls).toEqual([]);
    });

    it.each([
      ['{"email":"b@x.example","consent":true}', "application/json"],
      ["email=b%40x.example&consent=yes", "application/x-www-form-urlencoded"],
    ])("%s → PDF and one HubSpot submission", async (body, type) => {
      calls.length = 0;
      const res = await send(body, type);
      expect(res.status).toBe(200);
      expect(calls).toEqual(["https://api.hsforms.com/submissions/v3/integration/submit/000/test-guid"]);
    });
  });
});
