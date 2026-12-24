import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseAuditRecord } from "@/lib/audit";
import { CrawlRefused, type UrlScanResult } from "@/lib/crawl";
import { fixtureAgents, fixtureSnapshot } from "@/lib/fixtures";
import { scanSnapshot } from "@/lib/scan";
import { assertNotCommittable, BATCH_MAX_SITES, loadRun, parseUrlList, runBatch, summaryCsv } from "@/server/audit-batch";
import { toCsv } from "@/server/csv";
import { SCANS_PER_HOUR_TOTAL } from "@/server/limits";
import { pdfText } from "../helpers/pdf-text";
import { fixtureRoutes, SiteServer, testGuard } from "../helpers/site-server";

const tmp = () => mkdtempSync(join(tmpdir(), "cs-audit-"));

describe("the list of sites", () => {
  it("skips blanks and comments, adds https:// and drops repeats", () => {
    expect(parseUrlList("\uFEFF# targets\r\nshop.example\r\n\r\nhttps://shop.example/\n http://other.example/a \n")).toEqual(["https://shop.example/", "http://other.example/a"]);
  });

  it("names every bad line and takes no part of the list", () => {
    expect(() => parseUrlList("shop.example\nftp://files.example\nnot a site")).toThrow(/line 2: ftp:.*\nline 3: not a site/);
    expect(() => parseUrlList("# nothing\n")).toThrow("no addresses");
  });

  it("takes no more sites than the app's hourly total", () => {
    expect(BATCH_MAX_SITES).toBe(SCANS_PER_HOUR_TOTAL);
    const list = (n: number) => Array.from({ length: n }, (_, i) => `s${i}.example`).join("\n");
    expect(parseUrlList(list(BATCH_MAX_SITES))).toHaveLength(BATCH_MAX_SITES);
    expect(() => parseUrlList(list(BATCH_MAX_SITES + 1))).toThrow(/at most/);
  });

  it("keeps lists and output out of the public repository", () => {
    const repo = process.cwd();
    for (const bad of ["sites.txt", "docs/audits", "auditsx", "."]) expect(() => assertNotCommittable(resolve(repo, bad), repo), bad).toThrow(/inside the repository/);
    for (const ok of ["audits", "audits/x/y", "../elsewhere", "/tmp/x"]) expect(() => assertNotCommittable(resolve(repo, ok), repo), ok).not.toThrow();
    expect(execFileSync("git", ["check-ignore", "audits/x/scan.json"], { cwd: repo, encoding: "utf8" }).trim()).toBe("audits/x/scan.json");
  });
});

describe("a batch against the local fixture server", () => {
  let srv: SiteServer;
  let base: (host: string) => string;
  const first = join(tmp(), "first");
  const second = join(tmp(), "second");

  beforeAll(async () => {
    srv = await new SiteServer().start();
    base = (host) => `http://${host}:${srv.port}`;
    const good = fixtureRoutes("good-shop", base("shop.test"));
    const { "/llms.txt": _gone, ...withoutLlms } = good;
    void _gone;
    srv.site("shop.test", withoutLlms);
    srv.site("walled.test", fixtureRoutes("walled-shop", base("walled.test")));
    srv.site("closed.test", { "/robots.txt": { type: "text/plain", body: "User-agent: *\nDisallow: /\n" }, "/": { body: "<h1>closed</h1>" } });
    const urls = parseUrlList([base("shop.test"), base("closed.test"), "http://127.0.0.1/", base("walled.test")].join("\n"));
    await runBatch(urls, { outDir: first, crawl: { guard: testGuard } });
    srv.site("shop.test", good); // the client published llms.txt
    await runBatch([`${base("shop.test")}/`, `${base("closed.test")}/`], { outDir: second, previousDir: first, crawl: { guard: testGuard } });
  }, 240_000);
  afterAll(() => srv.stop());

  const lines = (dir: string) => readFileSync(join(dir, "summary.csv"), "utf8").trimEnd().split("\r\n");

  it("writes one report and one saved scan per site it could read, and a row for every site", () => {
    expect(readdirSync(first).sort()).toEqual(["shop.test", "summary.csv", "walled.test"]);
    for (const h of ["shop.test", "walled.test"]) {
      const files = readdirSync(join(first, h)).sort();
      expect(files).toEqual([expect.stringMatching(new RegExp(`^agent-readiness-audit-${h}-\\d{4}-\\d\\d-\\d\\d\\.pdf$`)), "scan.json"]);
      const saved = parseAuditRecord(readFileSync(join(first, h, "scan.json"), "utf8"));
      expect(saved.fixList.source).toBe("template");
      expect(readFileSync(join(first, h, "scan.json"), "utf8")).not.toMatch(/<html|<!doctype/i); // no page HTML at rest (D-29)
      expect(pdfText(readFileSync(join(first, h, files[0]!)))).toContain(saved.scorecard.url);
    }
    const rows = lines(first);
    expect(rows).toHaveLength(5);
    expect(rows[2]).toMatch(/closed\.test:\d+\/,refused,robots\.txt disallows CrawlspaceBot/);
    expect(rows[3]).toMatch(/^http:\/\/127\.0\.0\.1\/,refused,/);
  });

  it("read nothing but robots.txt on the site that said no, and sent only GETs, a second apart", () => {
    expect([...new Set(srv.hits.filter((h) => h.host === "closed.test").map((h) => h.path))]).toEqual(["/robots.txt"]);
    expect([...new Set(srv.hits.map((h) => h.method))]).toEqual(["GET"]);
    const times = srv.hits.filter((h) => h.host === "walled.test").map((h) => h.at);
    // starts are spaced by the crawler (CS-02 checks them exactly); arrival here allows for the loopback trip
    for (let i = 1; i < times.length; i++) expect(times[i]! - times[i - 1]!).toBeGreaterThan(900);
  });

  it("the re-scan compares with the earlier run", () => {
    const pdf = readdirSync(join(second, "shop.test")).find((f) => f.endsWith(".pdf"))!;
    const text = pdfText(readFileSync(join(second, "shop.test", pdf))).replace(/\s+/g, " ");
    expect(text).toContain("What changed since");
    expect(text).toContain("[D1]: Fail to Pass");
    const header = lines(second)[0]!.split(",");
    const row = lines(second)[1]!.split(",");
    expect(Number(row[header.indexOf("fixed")])).toBeGreaterThanOrEqual(1);
    expect(row[header.indexOf("previous_overall")]).not.toBe("");
  });

  it("does not write over an earlier run", async () => {
    await expect(runBatch(["https://x.example/"], { outDir: first })).rejects.toThrow(/already holds a run/);
  });
});

describe("a batch with a stand-in scanner", () => {
  const card = scanSnapshot(fixtureSnapshot("walled-shop"), { agents: fixtureAgents() });
  const good = (url: string): UrlScanResult => ({ card: { ...card, url }, snapshot: { ...fixtureSnapshot("walled-shop"), url }, report: { requests: [], renderEvents: [], skipped: [], notes: [], rendered: true } });

  it("goes one at a time, and a refusal, a crash or a scan past its deadline does not stop the rest", async () => {
    let running = 0;
    let most = 0;
    const out = tmp();
    const logged: string[] = [];
    const rows = await runBatch(["https://a.example/", "https://b.example/", "https://c.example/", "https://a.example/x"], {
      outDir: out,
      deadlineMs: 1000,
      log: (l) => logged.push(l),
      scan: async (url) => {
        most = Math.max(most, ++running);
        try {
          await new Promise((r) => setTimeout(r, 5));
          if (url.includes("b.example")) throw new CrawlRefused("the home page https://b.example/ answered HTTP 500; not scanning");
          if (url.includes("c.example")) throw new Error("secret internal detail");
          return good(url);
        } finally {
          running--;
        }
      },
    });
    expect(most).toBe(1);
    expect(rows.map((r) => r.status)).toEqual(["done", "refused", "failed", "done"]);
    const csv = readFileSync(join(out, "summary.csv"), "utf8");
    expect(csv).toContain("answered HTTP 500");
    expect(csv).not.toContain("secret internal detail");
    expect(logged.join("\n")).toContain("secret internal detail");
    expect(existsSync(join(out, "a.example-2", "scan.json"))).toBe(true);
  });

  it("gives up on a site at the deadline and goes on", async () => {
    const rows = await runBatch(["https://slow.example/", "https://a.example/"], { outDir: tmp(), deadlineMs: 300, scan: (url) => (url.includes("slow") ? new Promise(() => {}) : Promise.resolve(good(url))) });
    expect(rows.map((r) => [r.status, r.note])).toEqual([["failed", "It took too long and was stopped"], ["done", ""]]);
  });

  it("says when there is no earlier scan, and leaves out a broken one", async () => {
    const prev = tmp();
    execFileSync("mkdir", [join(prev, "a.example")]);
    writeFileSync(join(prev, "a.example", "scan.json"), "{}");
    const logged: string[] = [];
    expect(loadRun(prev, (l) => logged.push(l))).toEqual([]);
    expect(logged[0]).toContain("not a saved scan");
    const [row] = await runBatch(["https://a.example/"], { outDir: tmp(), previousDir: prev, scan: async (u) => good(u) });
    expect(row).toMatchObject({ status: "done", note: "no earlier scan of this site to compare with" });
    expect(row!.audit!.diff).toBeNull();
  });

  it("a cell that a spreadsheet would run is defused, and a score that fell stays a number", () => {
    expect(toCsv(["change", "text"], [[-4.5, "-4.5"]])).toBe("change,text\r\n-4.5,'-4.5\r\n");
    expect(summaryCsv([{ url: "=1+1", status: "failed", note: "", audit: null, report: "" }])).toContain("\r\n'=1+1,failed");
  });
});
