// PRD-09, independent review 2026-12-24 (finding B-1, D-212): POST /api/scans end to end, flag off and flag on.
// The flag-off half pins what production does today: ownership fields in a request are never read, the scan is
// accepted exactly as a plain one, and the stored report row holds no `ownership` key.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { answerField, OWNERSHIP_QUESTIONS, OWNERSHIP_VERSION } from "@/lib/ownership";
import { OWNERSHIP_FORM_TEXT } from "@/lib/report/words";
import { INJECT_KEY } from "@/server/crawl-options";
import { getDb } from "@/server/db";
import { OWNERSHIP_FLAG } from "@/server/ownership";
import { fixtureRoutes, SiteServer, testGuard } from "../helpers/site-server";

const dir = mkdtempSync(join(tmpdir(), "cs-own-route-"));
const SVC = Symbol.for("crawlspace.scanService");
const G = globalThis as Record<symbol, unknown>;
const saved = { db: process.env.DATABASE_FILE, flag: process.env[OWNERSHIP_FLAG] };
const restore = (name: string, v: string | undefined) => (v === undefined ? delete process.env[name] : (process.env[name] = v));

const ANSWERS = Object.fromEntries(OWNERSHIP_QUESTIONS.map((q) => [q.id, 3]));
const json = (body: unknown) => new Request("http://app.local/api/scans", { method: "POST", headers: { host: "app.local", "content-type": "application/json" }, body: JSON.stringify(body) });
const form = (fields: Record<string, string>) =>
  new Request("http://app.local/api/scans", { method: "POST", headers: { host: "app.local", "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(fields).toString() });

let srv: SiteServer;
let site: string;
beforeAll(async () => {
  srv = await new SiteServer().start();
  site = srv.site("goodshop.test", fixtureRoutes("good-shop", `http://goodshop.test:${srv.port}`));
});
afterAll(async () => {
  await srv.stop();
  delete G[INJECT_KEY];
  delete G[SVC];
  restore("DATABASE_FILE", saved.db);
  restore(OWNERSHIP_FLAG, saved.flag);
});

/** A fresh service on its own database, with the flag as given (the store reads it once, when the service starts). */
async function start(name: string, flag: string | undefined) {
  process.env.DATABASE_FILE = join(dir, name, "crawlspace.db");
  restore(OWNERSHIP_FLAG, flag);
  delete G[SVC];
  G[INJECT_KEY] = { crawl: { guard: testGuard }, model: null };
  const { POST } = await import("@/app/api/scans/route");
  const { getScanService } = await import("@/server/scan-service");
  const svc = await getScanService();
  const storedCrawl = async (id: string) => JSON.parse((await getDb().report.findUnique({ where: { scanId: id } }))!.crawl) as Record<string, unknown>;
  return { POST, svc, storedCrawl };
}

describe("POST /api/scans with CRAWLSPACE_OWNERSHIP_ENABLED unset (production today)", () => {
  it("answers in a JSON or form request are ignored: same 201/303 as a plain scan, and the stored row has no ownership key", async () => {
    const { POST, svc, storedCrawl } = await start("off", undefined);
    const plain = await POST(json({ url: `${site}/?p=1` }));
    const answered = await POST(json({ url: `${site}/?p=2`, ownership: ANSWERS }));
    // incomplete and malformed answers are not even looked at: no 400
    const junk = await POST(json({ url: `${site}/?p=3`, ownership: { owner: "<script>", extra: [1, 2] } }));
    const posted = await POST(form({ url: `${site}/?p=4`, ownership: "yes", [answerField("owner")]: "3" }));
    expect([plain.status, answered.status, junk.status, posted.status]).toEqual([201, 201, 201, 303]);
    expect(posted.headers.get("location")).toMatch(/^\/scans\/[A-Za-z0-9_-]{16}$/);
    await svc.idle();
    const ids = [((await plain.json()) as { id: string }).id, ((await answered.json()) as { id: string }).id, ((await junk.json()) as { id: string }).id, posted.headers.get("location")!.split("/").pop()!];
    const rows = await Promise.all(ids.map(storedCrawl));
    for (const row of rows) {
      expect(row).not.toHaveProperty("ownership");
      expect(Object.keys(row)).toEqual(Object.keys(rows[0]!)); // the same stored shape as the plain scan
    }
    for (const id of ids) {
      const view = (await svc.store.get(id))!;
      expect(view.status).toBe("done");
      expect(view.report).not.toHaveProperty("ownership");
      expect(await svc.store.ownershipRecord(id)).toBeNull();
    }
  }, 180_000);
});

describe("POST /api/scans with CRAWLSPACE_OWNERSHIP_ENABLED=1", () => {
  it("complete answers are stored with the scan; incomplete ones are refused with the fixed sentence and nothing is scanned", async () => {
    const { POST, svc, storedCrawl } = await start("on", "1");
    const ok = await POST(json({ url: `${site}/?q=1`, ownership: ANSWERS }));
    expect(ok.status).toBe(201);
    const bad = await POST(json({ url: `${site}/?q=2`, ownership: { ...ANSWERS, owner: 4 } }));
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: OWNERSHIP_FORM_TEXT.incomplete });
    const badForm = await POST(form({ url: `${site}/?q=3`, ownership: "yes", [answerField("owner")]: "3" }));
    expect(badForm.status).toBe(303);
    expect(badForm.headers.get("location")).toBe("/?error=scan-ownership#url");
    await svc.idle();
    const id = ((await ok.json()) as { id: string }).id;
    expect((await storedCrawl(id)).ownership).toEqual({ version: OWNERSHIP_VERSION, answers: ANSWERS });
    expect(await getDb().scan.count()).toBe(1); // the two refused requests made no scan row
  }, 120_000);
});
