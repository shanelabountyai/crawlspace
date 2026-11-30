// Fixes from the independent review of PRD-03 (D-136): each test failed before its fix.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, describe, expect, it } from "vitest";
import { Report } from "@/app/components/Report";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CrawlRefused } from "@/lib/crawl";
import { fixtureAgents, fixtureSnapshot } from "@/lib/fixtures";
import { generateFixList, type FixListModel } from "@/lib/fixlist";
import { publicCause, publicReason, publicScanError } from "@/lib/report/words";
import { scanSnapshot } from "@/lib/scan";
import { openDb, type Db } from "@/server/db";
import { EVIDENCE_DETAIL_MAX_CHARS, EVIDENCE_ITEMS_MAX_PER_CHECK } from "@/server/limits";
import { ScanService } from "@/server/scan-service";
import { clipCrawl, clipFixList, clipScorecard, clipText, ScanStore } from "@/server/store";
import { testGuard } from "../helpers/site-server";

const dir = mkdtempSync(join(tmpdir(), "cs-rev03-"));
const dbs: Db[] = [];
let n = 0;
const store = () => {
  const db = openDb(join(dir, `r${n++}.db`));
  dbs.push(db);
  return new ScanStore(db);
};
afterAll(async () => {
  for (const db of dbs) await db.$disconnect();
});
const card = () => scanSnapshot(fixtureSnapshot("good-shop"), { agents: fixtureAgents() });
const report = { requests: [], renderEvents: [], skipped: [], notes: [], rendered: true };

describe("M1: evidence URLs are bounded too", () => {
  it("a 100,000-character page URL in every evidence item no longer makes a 90 MB row", async () => {
    const long = `https://shop.test/products/${"a".repeat(100_000)}`;
    const c = card();
    const hostile = { ...c, checks: c.checks.map((k) => ({ ...k, evidence: Array.from({ length: 50 }, (_, i) => ({ url: long, selector: "x", detail: `d${i}` })) })) };
    const clipped = clipScorecard(hostile);
    expect(JSON.stringify(clipped).length).toBeLessThan(2_500_000);
    for (const k of clipped.checks) for (const e of k.evidence) expect((e.url ?? "").length).toBeLessThanOrEqual(EVIDENCE_DETAIL_MAX_CHARS);
    const fl = clipFixList({ source: "template", items: [{ checkId: "A1", title: "t", why: "w", how: "h", evidenceUrls: Array.from({ length: 500 }, () => long), source: "template" }], dropped: { total: 0, byReason: {} as never, items: [] } });
    expect(fl.items[0]!.evidenceUrls.length).toBeLessThanOrEqual(EVIDENCE_ITEMS_MAX_PER_CHECK);
    expect(Math.max(...fl.items[0]!.evidenceUrls.map((u) => u.length))).toBeLessThanOrEqual(EVIDENCE_DETAIL_MAX_CHARS);
  });
});

describe("M2: skipped URLs and crawl notes are counted, not only clipped", () => {
  it("150,000 skipped links → at most the item cap plus one line saying how many more", () => {
    const crawl = clipCrawl({
      pageRequests: 3,
      assetRequests: 0,
      blockedBrowserRequests: 0,
      skipped: Array.from({ length: 150_000 }, (_, i) => ({ url: `https://shop.test/products/a${i}`, reason: "robots.txt disallows CrawlspaceBot" })),
      notes: Array.from({ length: 900 }, (_, i) => `note ${i}`),
    });
    expect(crawl.skipped).toHaveLength(EVIDENCE_ITEMS_MAX_PER_CHECK + 1);
    expect(crawl.skipped.at(-1)).toEqual({ url: "", reason: `${150_000 - EVIDENCE_ITEMS_MAX_PER_CHECK} more were skipped and not kept` });
    expect(crawl.notes).toHaveLength(EVIDENCE_ITEMS_MAX_PER_CHECK + 1);
    expect(crawl.notes.at(-1)).toBe(`${900 - EVIDENCE_ITEMS_MAX_PER_CHECK} more notes were not kept`);
    expect(JSON.stringify(crawl).length).toBeLessThan(20_000);
  });
});

describe("M3: clipping twice says the same as clipping once", () => {
  it("5,000 findings through the real service → the stored closing line still says 4,950 more", async () => {
    const c = card();
    const many = { ...c, checks: c.checks.map((k, i) => (i === 0 ? { ...k, evidence: Array.from({ length: 5000 }, (_, j) => ({ url: c.url, detail: `field ${j} has no label` })) } : k)) };
    const svc = new ScanService(store(), { crawl: { guard: testGuard }, model: null, scan: async () => ({ card: many, snapshot: fixtureSnapshot("good-shop"), report }) });
    const r = await svc.submit("https://many.test/");
    if (!r.ok) throw new Error("not accepted");
    await svc.idle();
    const ev = (await svc.store.get(r.id))!.report!.scorecard.checks[0]!.evidence;
    expect(ev).toHaveLength(EVIDENCE_ITEMS_MAX_PER_CHECK + 1);
    expect(ev.at(-1)!.detail).toBe("4950 more items like these were found and not kept");
    const once = clipScorecard(many);
    expect(clipScorecard(once)).toEqual(once);
    expect(clipScorecard(clipScorecard(once))).toEqual(once);
    const crawlOnce = clipCrawl({ pageRequests: 1, assetRequests: 0, blockedBrowserRequests: 0, skipped: Array.from({ length: 70 }, (_, i) => ({ url: `u${i}`, reason: "r" })), notes: Array.from({ length: 70 }, (_, i) => `n${i}`) });
    expect(clipCrawl(crawlOnce)).toEqual(crawlOnce);
  });

  it("a text is never cut in the middle of a character pair", () => {
    const s = "x".repeat(8) + "😀😀";
    expect(clipText(s, 10)).toBe(`${"x".repeat(8)}…`);
    expect(clipText("abc", 10)).toBe("abc");
  });
});

describe("M4: the cause inside a stated reason or a crawl note is a fixed word, never the exception's own text", () => {
  it.each([
    ["getaddrinfo ENOTFOUND intranet.corp", "the address could not be found"],
    ["connect ECONNREFUSED 10.1.2.3:8443", "the connection was refused"],
    ["read ECONNRESET", "the connection was closed"],
    ["The operation was aborted due to timeout", "no answer in time"],
    ["unable to verify the first certificate", "the secure connection failed"],
    ["too many redirects from https://x.test/", "too many redirects"],
    ["Cannot read properties of undefined (reading 'foo')", "an unexpected error"],
    ["browserType.launch: Executable doesn't exist at /opt/pw-browsers/chromium-1243/chrome-linux/chrome", "an unexpected error"],
  ])("%s → %s", (raw, word) => {
    expect(publicCause(raw)).toBe(word);
    expect(publicCause(word)).toBe(word); // already public: unchanged
  });

  it("the guard's own sentences are kept as written (D-62)", () => {
    for (const s of ["10.0.0.1 is a private, loopback, link-local or reserved address", "scheme ftp: is not allowed (http/https only)", "URLs with credentials are not allowed", "redirect loop between robots.txt files"]) expect(publicCause(s)).toBe(s);
  });

  it("stated reasons keep their lead-in and lose the raw cause", () => {
    expect(publicReason("could not fetch the home page: home page https://x.test/ failed: Cannot read properties of undefined (reading 'foo')")).toBe("could not fetch the home page: home page https://x.test/ failed: an unexpected error");
    expect(publicReason("robots.txt could not be read (connect ECONNREFUSED 10.1.2.3:443); treating as disallow-all and not scanning")).toBe("robots.txt could not be read (the connection was refused); treating as disallow-all and not scanning");
    expect(publicReason("robots.txt on b.test (the home page redirects there) could not be read (getaddrinfo ENOTFOUND b.test); treating as disallow-all and not scanning")).toBe(
      "robots.txt on b.test (the home page redirects there) could not be read (the address could not be found); treating as disallow-all and not scanning",
    );
    expect(publicReason("could not resolve intranet.corp: getaddrinfo ENOTFOUND intranet.corp")).toBe("could not resolve intranet.corp");
    expect(publicReason("render of https://x.test/p failed, using raw HTML: page.goto: Timeout 15000ms exceeded.")).toBe("render of https://x.test/p failed, using raw HTML: no answer in time");
    // unchanged: reasons with no embedded cause
    for (const s of ["robots.txt disallows CrawlspaceBot from /; not scanning", "the home page https://x.test/ answered HTTP 404; not scanning", "robots.txt returned 503; treating as disallow-all and not scanning", "rendering failed for 2 of 4 pages; the checks that need the rendered page (categories B and E) are marked not applicable"])
      expect(publicReason(s)).toBe(s);
  });

  it("a refused scan is stored and served with the fixed cause; the raw text goes to the log", async () => {
    const logged: string[] = [];
    const raw = "could not fetch the home page: home page https://x.test/ failed: connect ECONNREFUSED 10.9.8.7:443";
    const svc = new ScanService(store(), {
      crawl: { guard: testGuard },
      model: null,
      log: (m, c) => logged.push(`${m} ${c instanceof Error ? c.message : ""}`),
      scan: async () => {
        throw new CrawlRefused(raw);
      },
    });
    const r = await svc.submit("https://x.test/");
    if (!r.ok) throw new Error("not accepted");
    await svc.idle();
    const view = (await svc.store.get(r.id))!;
    expect(view.error).toBe("refused: could not fetch the home page: home page https://x.test/ failed: the connection was refused");
    expect(JSON.stringify(view)).not.toMatch(/ECONNREFUSED|10\.9\.8\.7/);
    expect(logged.join("\n")).toContain("ECONNREFUSED 10.9.8.7:443");
    // rows stored before this change are cleaned on the way out as well
    expect(publicScanError(`refused: ${raw}`)).toBe(view.error);
  });

  it("crawl notes of a finished scan are stored and served without the raw cause, old rows included", async () => {
    const s = store();
    const c = card();
    const id = await s.create(c.url);
    await s.markDone(id, c, await generateFixList(c), { pageRequests: 1, assetRequests: 0, blockedBrowserRequests: 0, skipped: [{ url: "https://x.test/a", reason: "refused: x.test resolves to 10.0.0.1, a private, loopback, link-local or reserved address" }], notes: ["render of https://x.test/ failed, using raw HTML: browserType.launch: Executable doesn't exist at /opt/pw/chrome", "sitemap https://x.test/sitemap.xml failed: read ECONNRESET"] });
    const crawl = (await s.get(id))!.report!.crawl;
    expect(crawl.notes).toEqual(["render of https://x.test/ failed, using raw HTML: an unexpected error", "sitemap https://x.test/sitemap.xml failed: the connection was closed"]);
    expect(crawl.skipped[0]!.reason).toMatch(/private, loopback/); // the guard's sentence, as before
  });
});

describe("S2: a scan stopped at its deadline does not go on to ask the model", () => {
  it("the fix list is not generated for a late result", async () => {
    let calls = 0;
    const model: FixListModel = {
      name: "counting",
      complete: async () => {
        calls++;
        return "[]";
      },
    };
    let finish: () => void = () => undefined;
    const svc = new ScanService(store(), {
      crawl: { guard: testGuard },
      model,
      limits: { deadlineMs: 30 },
      log: () => undefined,
      scan: () => new Promise((resolve) => (finish = () => resolve({ card: scanSnapshot(fixtureSnapshot("walled-shop"), { agents: fixtureAgents() }), snapshot: fixtureSnapshot("walled-shop"), report }))),
    });
    const r = await svc.submit("https://late.test/");
    if (!r.ok) throw new Error("not accepted");
    await svc.idle();
    finish();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(calls).toBe(0);
    expect((await svc.store.get(r.id))!.status).toBe("failed");
  });
});

// Second pass of the same reviewer over the fixes above (D-136).
describe("review, second pass", () => {
  it("F1: a prefixed 'could not resolve' loses its raw tail too", () => {
    const raw = "Cannot read properties of undefined at /opt/render/project/src/a.js";
    expect(publicReason(`could not fetch the home page: refused: could not resolve x.test: ${raw}`)).toBe("could not fetch the home page: refused: could not resolve x.test");
    expect(publicReason(`refused: could not resolve x.test: ${raw}`)).toBe("refused: could not resolve x.test");
    expect(publicScanError(`refused: could not fetch the home page: refused: could not resolve x.test: ${raw}`)).toBe("refused: could not fetch the home page: refused: could not resolve x.test");
    const crawl = clipCrawl({ pageRequests: 1, assetRequests: 0, blockedBrowserRequests: 0, skipped: [{ url: "https://x.test/", reason: `refused: could not resolve x.test: ${raw}` }], notes: [] });
    expect(crawl.skipped[0]!.reason).toBe("refused: could not resolve x.test");
  });

  it("F2: an error message that merely contains a guard phrase is not passed through", () => {
    expect(publicCause("Cannot read properties of /opt/render/project/src/a.js because navigation is not allowed")).toBe("an unexpected error");
    expect(publicCause("TypeError: x is not a valid URL at /app/secret.js:3")).toBe("an unexpected error");
    for (const s of ["x.test resolves to 10.0.0.5, a private, loopback, link-local or reserved address", "refused at connect: x.test resolves to 10.0.0.5", "x.test has no addresses", "not a valid URL", "page budget used up (home page)"])
      expect(publicCause(s)).toBe(s);
  });

  it("F3: a 2 MB hostile text is handled in well under a second", () => {
    const hostile = " could not be read (".repeat(100_000);
    const t0 = performance.now();
    publicReason(hostile);
    publicReason(`${hostile}); treating as disallow-all and not scanning`);
    clipCrawl({ pageRequests: 1, assetRequests: 0, blockedBrowserRequests: 0, skipped: [{ url: "u", reason: hostile }], notes: [hostile, " failed: ".repeat(200_000)] });
    expect(performance.now() - t0).toBeLessThan(1000);
  });

  it("F5: the closing skipped line has no empty address in front of it on the page", () => {
    const html = renderToStaticMarkup(
      createElement(Report, {
        scannedAt: null,
        report: {
          finalUrl: "https://shop.test/",
          siteType: "ecommerce",
          rubricVersion: 1,
          overall: 100,
          scorecard: card(),
          fixList: { source: "template", items: [], dropped: { total: 0, byReason: {} as never, items: [] } },
          crawl: clipCrawl({ pageRequests: 1, assetRequests: 0, blockedBrowserRequests: 0, skipped: Array.from({ length: 60 }, (_, i) => ({ url: `https://shop.test/p${i}`, reason: "robots.txt disallows CrawlspaceBot" })), notes: [] }),
        },
      }),
    );
    expect(html).toContain("10 more were skipped and not kept");
    expect(html).not.toContain("<code></code>");
  });
});
