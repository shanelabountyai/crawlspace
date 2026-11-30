// PRD-03 requirements 1 and 2 (acceptance 1 to 3): per-client and total hourly limits on new scans.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { INJECT_KEY } from "@/server/crawl-options";
import { openDb, type Db } from "@/server/db";
import { PRODUCTION_SCAN_LIMITS, SCANS_PER_CLIENT_PER_HOUR, SCANS_PER_HOUR_TOTAL, WindowCounter } from "@/server/limits";
import { clientKey } from "@/server/operator-auth";
import { resolveDeps, ScanService } from "@/server/scan-service";
import { ScanStore } from "@/server/store";
import { SiteServer, testGuard } from "../helpers/site-server";

const dir = mkdtempSync(join(tmpdir(), "cs-limits-"));
const dbs: Db[] = [];
let n = 0;
function store(): ScanStore {
  const db = openDb(join(dir, `s${n++}.db`));
  dbs.push(db);
  return new ScanStore(db);
}

let srv: SiteServer;
let closed: string;
beforeAll(async () => {
  srv = await new SiteServer().start();
  // robots.txt disallows everything, so each accepted scan ends quickly without crawling
  closed = srv.site("closed.test", { "/robots.txt": { type: "text/plain", body: "User-agent: *\nDisallow: /\n" }, "/": { body: "<h1>x</h1>" } });
});
afterAll(async () => {
  await srv.stop();
  for (const db of dbs) await db.$disconnect();
});

/** A request as the app sees it behind `hops` proxies: the client's address is the entry the last proxy appended. */
const from = (xff: string | null) => new Request("http://app.local/api/scans", { method: "POST", headers: xff === null ? {} : { "x-forwarded-for": xff } });
const crawl = { guard: testGuard, render: false } as const;
const HOPS = 1;

describe("the numbers are Shane's (D-127) and production is wired to them", () => {
  it("5 new scans per client per hour, 60 per hour in total", () => {
    expect(SCANS_PER_CLIENT_PER_HOUR).toBe(5);
    expect(SCANS_PER_HOUR_TOTAL).toBe(60);
    expect(resolveDeps().limits).toEqual(PRODUCTION_SCAN_LIMITS);
    expect(PRODUCTION_SCAN_LIMITS).toMatchObject({ perClientPerHour: 5, totalPerHour: 60 });
  });

  it("no environment variable changes a limit; only the in-process e2e hook can (D-27)", () => {
    process.env.CRAWLSPACE_SCANS_PER_CLIENT_PER_HOUR = "100000";
    try {
      expect(resolveDeps().limits).toEqual(PRODUCTION_SCAN_LIMITS);
      (globalThis as Record<symbol, unknown>)[INJECT_KEY] = { scanLimits: { perClientPerHour: 7 } };
      expect(resolveDeps().limits).toEqual({ perClientPerHour: 7 });
    } finally {
      delete process.env.CRAWLSPACE_SCANS_PER_CLIENT_PER_HOUR;
      delete (globalThis as Record<symbol, unknown>)[INJECT_KEY];
    }
  });
});

describe("per-client limit on new scans (requirement 1)", () => {
  it("acceptance 1: with hops set, client A at its limit gets 429; client B still gets a scan", async () => {
    const svc = new ScanService(store(), { crawl, model: null, queueLimit: 100, limits: { perClientPerHour: 5, totalPerHour: 60 } });
    const a = clientKey(from("203.0.113.7"), HOPS);
    const b = clientKey(from("198.51.100.9"), HOPS);
    expect(a).not.toBe(b);
    for (let i = 0; i < 5; i++) expect((await svc.submit(`${closed}/?a=${i}`, { client: a })).ok).toBe(true);
    const sixth = await svc.submit(`${closed}/?a=5`, { client: a });
    expect(sixth).toMatchObject({ ok: false, status: 429 });
    expect((await svc.submit(`${closed}/?b=0`, { client: b })).ok).toBe(true);
    await svc.idle();
  }, 60_000);

  it("holds for submits that arrive together: 20 at once from one client, exactly 5 accepted", async () => {
    const svc = new ScanService(store(), { crawl, model: null, queueLimit: 100, limits: { perClientPerHour: 5 } });
    const results = await Promise.all(Array.from({ length: 20 }, (_, i) => svc.submit(`${closed}/?n=${i}`, { client: "203.0.113.7" })));
    expect(results.filter((r) => r.ok).length).toBe(5);
    expect(results.filter((r) => !r.ok && r.status === 429).length).toBe(15);
    await svc.idle();
  }, 60_000);

  it("the window slides: an hour later the client may scan again", async () => {
    let now = 1_000_000;
    const svc = new ScanService(store(), { crawl, model: null, queueLimit: 100, limits: { perClientPerHour: 2 }, now: () => now });
    expect((await svc.submit(`${closed}/?w=0`, { client: "c" })).ok).toBe(true);
    now += 30 * 60_000;
    expect((await svc.submit(`${closed}/?w=1`, { client: "c" })).ok).toBe(true);
    expect((await svc.submit(`${closed}/?w=2`, { client: "c" })).ok).toBe(false);
    now += 30 * 60_000 + 1; // the first one is now more than an hour old
    expect((await svc.submit(`${closed}/?w=3`, { client: "c" })).ok).toBe(true);
    expect((await svc.submit(`${closed}/?w=4`, { client: "c" })).ok).toBe(false);
    await svc.idle();
  }, 60_000);

  it("a refused address, a full queue and a failed insert cost the client nothing", async () => {
    const s = store();
    const svc = new ScanService(s, { crawl, model: null, queueLimit: 1, limits: { perClientPerHour: 1 } });
    expect(await svc.submit("http://127.0.0.1/", { client: "c" })).toMatchObject({ ok: false, status: 400 });
    const realCreate = s.create.bind(s);
    s.create = async () => {
      throw new Error("disk full");
    };
    await expect(svc.submit(`${closed}/?x=1`, { client: "c" })).rejects.toThrow("disk full");
    s.create = realCreate;
    expect((await svc.submit(`${closed}/?x=2`, { client: "other" })).ok).toBe(true); // fills the queue of 1
    expect(await svc.submit(`${closed}/?x=3`, { client: "c" })).toMatchObject({ ok: false, status: 429 }); // queue full, not counted
    await svc.idle();
    expect((await svc.submit(`${closed}/?x=4`, { client: "c" })).ok).toBe(true); // still has its one scan
    await svc.idle();
  }, 60_000);

  it("IPv6: addresses in one /64 share a bucket, another /64 does not", async () => {
    const svc = new ScanService(store(), { crawl, model: null, queueLimit: 100, limits: { perClientPerHour: 1 } });
    const a1 = clientKey(from("2001:db8:1:2::1"), HOPS);
    const a2 = clientKey(from("2001:db8:1:2:ffff:ffff:ffff:ffff"), HOPS);
    const other = clientKey(from("2001:db8:1:3::1"), HOPS);
    expect((await svc.submit(`${closed}/?v=1`, { client: a1 })).ok).toBe(true);
    expect(await svc.submit(`${closed}/?v=2`, { client: a2 })).toMatchObject({ ok: false, status: 429 });
    expect((await svc.submit(`${closed}/?v=3`, { client: other })).ok).toBe(true);
    await svc.idle();
  }, 60_000);
});

describe("unset CRAWLSPACE_TRUSTED_PROXY_HOPS (acceptance 2)", () => {
  it("everyone is in one shared bucket, and a made-up X-Forwarded-For does not buy more scans", async () => {
    const svc = new ScanService(store(), { crawl, model: null, queueLimit: 100, limits: { perClientPerHour: 5 } });
    const unset = 0;
    for (let i = 0; i < 5; i++) expect((await svc.submit(`${closed}/?s=${i}`, { client: clientKey(from(`198.51.100.${i}`), unset) })).ok).toBe(true);
    for (const spoof of ["203.0.113.250", "1.2.3.4, 5.6.7.8", "2001:db8::1", null])
      expect(await svc.submit(`${closed}/?s=spoof`, { client: clientKey(from(spoof), unset) })).toMatchObject({ ok: false, status: 429 });
    expect(await svc.submit(`${closed}/?s=none`)).toMatchObject({ ok: false, status: 429 }); // no client given at all → the same bucket
    await svc.idle();
  }, 60_000);

  it("with hops set, entries a client typed to the left of the trusted one are ignored", async () => {
    const svc = new ScanService(store(), { crawl, model: null, queueLimit: 100, limits: { perClientPerHour: 1 } });
    expect((await svc.submit(`${closed}/?t=0`, { client: clientKey(from("9.9.9.9, 203.0.113.7"), HOPS) })).ok).toBe(true);
    expect(await svc.submit(`${closed}/?t=1`, { client: clientKey(from("8.8.8.8, 203.0.113.7"), HOPS) })).toMatchObject({ ok: false, status: 429 });
    await svc.idle();
  }, 60_000);
});

describe("total hourly cap (requirement 2, acceptance 3)", () => {
  it("once reached, every client gets 429, whatever its own count", async () => {
    const svc = new ScanService(store(), { crawl, model: null, queueLimit: 100, limits: { perClientPerHour: 5, totalPerHour: 6 } });
    for (let i = 0; i < 6; i++) expect((await svc.submit(`${closed}/?g=${i}`, { client: `198.51.100.${i}` })).ok).toBe(true);
    expect(await svc.submit(`${closed}/?g=6`, { client: "203.0.113.1" })).toMatchObject({ ok: false, status: 429 });
    expect(await svc.submit(`${closed}/?g=7`, { client: "198.51.100.0" })).toMatchObject({ ok: false, status: 429 });
    await svc.idle();
  }, 60_000);

  it("the operator's rerun is not counted and not refused by the hourly limits; the queue limit still applies", async () => {
    const svc = new ScanService(store(), { crawl, model: null, queueLimit: 100, limits: { perClientPerHour: 1, totalPerHour: 1 } });
    expect((await svc.submit(`${closed}/?o=0`, { client: "c" })).ok).toBe(true);
    expect((await svc.submit(`${closed}/?o=0`, { operator: true })).ok).toBe(true);
    expect((await svc.submit(`${closed}/?o=1`, { operator: true })).ok).toBe(true);
    await svc.idle();
    const tight = new ScanService(store(), { crawl, model: null, queueLimit: 1, limits: { perClientPerHour: 1 } });
    expect((await tight.submit(`${closed}/?o=2`, { operator: true })).ok).toBe(true);
    expect(await tight.submit(`${closed}/?o=3`, { operator: true })).toMatchObject({ ok: false, status: 429 });
    await tight.idle();
  }, 60_000);
});

describe("POST /api/scans counts each request under its client address", () => {
  const savedDb = process.env.DATABASE_FILE;
  const savedHops = process.env.CRAWLSPACE_TRUSTED_PROXY_HOPS;
  const SVC = Symbol.for("crawlspace.scanService");
  afterAll(() => {
    delete (globalThis as Record<symbol, unknown>)[INJECT_KEY];
    delete (globalThis as Record<symbol, unknown>)[SVC];
    if (savedDb === undefined) delete process.env.DATABASE_FILE;
    else process.env.DATABASE_FILE = savedDb;
    if (savedHops === undefined) delete process.env.CRAWLSPACE_TRUSTED_PROXY_HOPS;
    else process.env.CRAWLSPACE_TRUSTED_PROXY_HOPS = savedHops;
  });
  const post = (url: string, xff: string) =>
    new Request("http://app.local/api/scans", { method: "POST", headers: { host: "app.local", "content-type": "application/json", "x-forwarded-for": xff }, body: JSON.stringify({ url }) });

  it("hops set: the sixth new scan from one address is 429 with the limit sentence; another address still gets 201", async () => {
    process.env.DATABASE_FILE = join(dir, "route", "crawlspace.db");
    process.env.CRAWLSPACE_TRUSTED_PROXY_HOPS = "1";
    delete (globalThis as Record<symbol, unknown>)[SVC];
    // Production numbers, the test guard only (the fixture site is on 127.0.0.1)
    (globalThis as Record<symbol, unknown>)[INJECT_KEY] = { crawl: { guard: testGuard }, model: null };
    const { POST } = await import("@/app/api/scans/route");
    for (let i = 0; i < SCANS_PER_CLIENT_PER_HOUR; i++) expect((await POST(post(`${closed}/?r=${i}`, "6.6.6.6, 203.0.113.7"))).status).toBe(201);
    const refused = await POST(post(`${closed}/?r=more`, "7.7.7.7, 203.0.113.7"));
    expect(refused.status).toBe(429);
    expect(await refused.json()).toEqual({ error: "the scanner has reached its hourly limit for new scans; try again later" });
    const { getScanService } = await import("@/server/scan-service");
    await (await getScanService()).idle(); // the queue of 5 (D-29) has to drain before anyone gets a new scan
    expect((await POST(post(`${closed}/?r=other`, "203.0.113.7, 198.51.100.9"))).status).toBe(201);
    await (await getScanService()).idle();
  }, 120_000);
});

describe("WindowCounter", () => {
  it("counts inside the window, forgets outside it, and gives a place back once", () => {
    const w = new WindowCounter(1000);
    const give = w.take("a", 0);
    w.take("a", 500);
    w.take("b", 600);
    expect(w.count("a", 900)).toBe(2);
    expect(w.count("a", 1000)).toBe(1); // the hit at 0 is a full window old
    give();
    give();
    expect(w.count("a", 1400)).toBe(1);
    expect(w.count("a", 1500)).toBe(0);
    expect(w.count("b", 1500)).toBe(1);
    w.take("c", 5000);
    expect(w.size).toBe(1); // a and b were dropped when their windows emptied
  });
});
