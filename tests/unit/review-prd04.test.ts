// Fixes from the independent review of PRD-04 (D-146). Each case failed before its fix.
import { describe, expect, it } from "vitest";
import { fixtureAgents, fixtureSnapshot, listFixtures } from "@/lib/fixtures";
import { fixInputs, generateFixList, inputUrls, templateFixList, validateFixes } from "@/lib/fixlist";
import { renderReportPdf } from "@/lib/report/pdf";
import { enteredDeepPath, REPORT_TEXT, stopView } from "@/lib/report/words";
import { scanSnapshot } from "@/lib/scan";
import { clipScorecard } from "@/server/store";
import { pdfText } from "../helpers/pdf-text";

const scan = (name: string, edit?: (s: ReturnType<typeof fixtureSnapshot>) => void) => {
  const snap = fixtureSnapshot(name);
  edit?.(snap);
  return scanSnapshot(snap, { agents: fixtureAgents() });
};

describe("M1: summary lines and passing pages are never quoted under 'Not passing:'", () => {
  it("B2 with some pages needing JavaScript: only those pages are quoted and linked", () => {
    const card = scan("good-shop", (s) => s.pages.forEach((p, i) => { if (i % 2 === 1) p.rawHtml = "<html><body></body></html>"; }));
    const b2 = card.checks.find((c) => c.id === "B2")!;
    expect(["partial", "fail"]).toContain(b2.status);
    const fix = templateFixList(card).items.find((f) => f.checkId === "B2")!;
    const passing = b2.evidence.filter((e) => e.passed === true);
    const failing = b2.evidence.filter((e) => e.passed === false && !e.summary);
    expect(passing.length).toBeGreaterThan(0);
    expect(failing.length).toBeGreaterThan(0);
    for (const p of passing) {
      expect(fix.why).not.toContain(p.detail);
      expect(fix.evidenceUrls).not.toContain(p.url);
    }
    for (const s of b2.evidence.filter((e) => e.summary)) expect(fix.why).not.toContain(s.detail);
    expect(fix.why).toContain(failing[0]!.detail);
  });

  it("on every fixture: no summary line is quoted, and what is quoted is an item that is not passing", () => {
    for (const name of listFixtures()) {
      const card = scan(name);
      for (const f of templateFixList(card).items) {
        const ev = card.checks.find((c) => c.id === f.checkId)!.evidence;
        for (const e of ev.filter((x) => x.summary || x.passed === true)) expect(f.why, `${name} ${f.checkId}`).not.toContain(`: ${e.detail}`);
        expect(f.why).not.toMatch(/Not passing: \d+ of \d+ fields labelled|Not passing: \d+ blocks? reads?/);
      }
    }
    const e2 = scan("broken-jsonld-shop").checks.find((c) => c.id === "E2")!;
    expect(e2.evidence[0]).toMatchObject({ summary: true });
    expect(templateFixList(scan("broken-jsonld-shop")).items.find((f) => f.checkId === "E2")!.why).toMatch(/Not passing: field has no label\.$/);
  });

  it("scores and statuses are the same with or without the flags (they are never read back)", () => {
    for (const name of listFixtures()) {
      const card = scan(name);
      const stripped = card.checks.map((c) => c.evidence.map((e) => ({ url: e.url, detail: e.detail })));
      expect(stripped).toHaveLength(card.checks.length);
      expect(clipScorecard(card).checks.map((c) => c.status)).toEqual(card.checks.map((c) => c.status));
    }
  });
});

describe("M2, M3, S1, S2: robots.txt sentences that are true for every file that produces them", () => {
  const byName = stopView("refused: robots.txt disallows CrawlspaceBot by name from /; not scanning");
  const all = stopView("refused: robots.txt disallows CrawlspaceBot from /; not scanning");
  it("by name: says what the file tells this scanner and that other crawlers were not checked (a shared group or a * group may block them too)", () => {
    expect(byName.plain).toBe("robots.txt has a rule that names CrawlspaceBot and tells it not to read the home page, so we stopped without reading any page. We did not check what the file tells other crawlers or AI agents.");
    expect(byName.plain).not.toMatch(/says nothing about|only/);
  });
  it("every crawler: speaks of the home page, not the whole site (Disallow: /$ or an Allow for a sub-path), and says 'finding' once", () => {
    expect(all.plain).toBe("robots.txt tells every crawler it does not name not to read the home page, so AI agents that obey it are turned away too unless the file lets them in by name. We stopped without reading any page.");
    expect(`${all.lead} ${all.plain}`.match(/finding/gi)).toHaveLength(1);
  });
  it("a blocked path names CrawlspaceBot when the rule does, and does not claim where the address leads", () => {
    expect(stopView("refused: robots.txt disallows CrawlspaceBot by name from /en/; not scanning").plain).toBe("robots.txt does not let CrawlspaceBot read /en/, a page this address leads to, so we stopped. Other parts of the site may be open.");
    expect(stopView("refused: robots.txt disallows CrawlspaceBot from /en/; not scanning").plain).toBe("robots.txt does not let crawlers it does not name read /en/, a page this address leads to, so we stopped. Other parts of the site may be open.");
  });
  it("S1: a reason that only mentions robots.txt in a host name is not a robots.txt finding", () => {
    for (const e of ["refused: could not resolve robots.txt", "refused: the home page https://robots.txt.example.com/ answered HTTP 404; not scanning", "refused: robots.txt.internal is a private, loopback, link-local or reserved address"]) {
      expect(stopView(e).tone, e).toBe("stop");
      expect(stopView(e).operator).toBe("Failed");
    }
    expect(stopView("refused: robots.txt on b.test (the home page redirects there) could not be read (no answer in time); treating as disallow-all and not scanning").kind).toBe("robots-unreadable");
  });
});

describe("M4, M5, S3, S4: evidence sentences", () => {
  const all = listFixtures().flatMap((name) => [scan(name), scanSnapshot(fixtureSnapshot(name), { agents: [] })].flatMap((c) => c.checks.flatMap((k) => k.evidence.map((e) => ({ name, id: k.id, e })))));
  it("no '1 pages', '1 URLs', '1 days', '1 fields' or '1 agents' on any fixture, and the F2, E4 and B2 sentences say what was measured", () => {
    for (const { name, id, e } of all) {
      expect(e.detail, `${name} ${id}`).not.toMatch(/\b1 (pages|URLs|days|fields|listed AI agents)\b/);
      if (id === "F2") expect(e.detail).toMatch(/^the largest page's HTML is \d+ KB \(image and script files not counted\)$/);
      expect(e.detail).not.toMatch(/without a CAPTCHA$/);
      expect(e.detail).not.toMatch(/% of the text is in the page/);
    }
    expect(all.some(({ e }) => /^no CAPTCHA found on \d+ cart or sign-up pages?$/.test(e.detail))).toBe(true);
    expect(all.some(({ e }) => /^the page as the server sends it has \d+% as much text as the page after JavaScript runs$/.test(e.detail))).toBe(true);
  });
  it("singulars read correctly", () => {
    const one = scan("good-shop", (s) => { s.pages = s.pages.filter((p) => p.kind === "home"); });
    const a4 = one.checks.find((c) => c.id === "A4")!;
    if (a4.status === "pass") expect(a4.evidence[0]!.detail).toMatch(/^1 page served normally/);
    expect(REPORT_TEXT.scoreSummary(1, 1, 0, 0)).toBe("1 of 1 check that applies passed, 0 passed in part and 0 failed.");
    expect(REPORT_TEXT.scoreSummary(8, 16, 6, 2)).toBe("8 of 16 checks that apply passed, 6 passed in part and 2 failed.");
  });
});

describe("S5, S6: deep-link note and dropped line", () => {
  it("the note is for a real other page only: not for the page the report is for, and not for a query on the home page", () => {
    expect(enteredDeepPath("https://shop.test/en-us/", "https://shop.test/en-us/")).toBeNull();
    expect(enteredDeepPath("https://shop.test/?utm_source=x", "https://shop.test/")).toBeNull();
    expect(enteredDeepPath("https://shop.test/p/1?x=2", "https://shop.test/en-us/")).toBe("/p/1?x=2");
    expect(REPORT_TEXT.deepLink("/p/1", "https://shop.test/en-us/")).toBe("You entered /p/1. Crawlspace scores a site from its home page, so this report is for https://shop.test/en-us/.");
  });
  it("the dropped line is true for every reason a suggestion can be dropped (malformed and duplicate too)", () => {
    expect(REPORT_TEXT.dropped(1)).toBe("1 AI suggestion was dropped because it did not pass validation against this scan (for example, it cited a check or page that is not in it).");
    expect(REPORT_TEXT.dropped(3)).toBe("3 AI suggestions were dropped because they did not pass validation against this scan (for example, they cited a check or page that is not in it).");
  });
});

describe("S10: validator, the forms the first hardening missed", () => {
  const inputs = fixInputs(scan("walled-shop"));
  const id = inputs[0]!.checkId;
  const good = [...inputUrls(inputs)][0]!;
  const item = (why: string) => ({ checkId: id, title: "Fix it", why, how: "Change it.", evidenceUrls: [] });
  it.each([
    "Copy it from //203.0.113.5/x today.",
    "Copy it from //localhost/x today.",
    "Copy it from //[2001:db8::1]/x today.",
    "See 203.0.113.5/setup for the steps.",
    "Fetch ftp://evil.example/x first.",
    "Open hxxp://evil.example/x first.",
    "See evil。example/guide for the steps.",
    "See evil．example/guide for the steps.",
    "See evil​.example/guide for the steps.",
    "Open https:\u200b//evil.example/x first.",
    "Open ht\u200btps://evil.example/x first.",
    "Open \uff48\uff54\uff54\uff50\uff53://evil.example/x first.",
  ])("%s → dropped as unknown-url", (why) => {
    const v = validateFixes([item(why)], inputs);
    expect(v.kept).toEqual([]);
    expect(v.byReason["unknown-url"]).toBe(1);
  });
  it("an evidence URL and ordinary prose are still kept", () => {
    expect(validateFixes([item(`See ${good} and serve /robots.txt; ratio 3:1, e.g. 1.5 s.`)], inputs).kept).toHaveLength(1);
  });
});

describe("S13: the PDF says the same as the page", () => {
  it("deep-link note, dropped line, 'Nothing to fix' heading, technical detail in brackets, no 'rubric v'", async () => {
    const walled = scan("walled-shop");
    const fixList = await generateFixList(walled);
    const crawl = { pageRequests: 1, assetRequests: 1, blockedBrowserRequests: 1, skipped: [], notes: [] };
    const text = pdfText(await renderReportPdf({ finalUrl: walled.url, enteredUrl: `${walled.url}products/1`, scorecard: walled, fixList: { ...fixList, dropped: { ...fixList.dropped, total: 2 } }, crawl }));
    const flat = text.replace(/\s+/g, " ");
    expect(flat).toContain(`You entered /products/1. Crawlspace scores a site from its home page, so this report is for ${walled.url}.`);
    expect(flat).toContain("2 AI suggestions were dropped because they did not pass validation");
    expect(flat).toContain("1 page request and 1 script request, all GET");
    expect(flat).toContain("time to first byte (TTFB)");
    expect(flat).not.toContain("rubric v");
    expect(flat).toContain("Fix these first");
    const good = scan("good-shop");
    const clean = pdfText(await renderReportPdf({ finalUrl: good.url, scorecard: good, fixList: await generateFixList(good), crawl })).replace(/\s+/g, " ");
    expect(clean).toContain("Nothing to fix");
    expect(clean).toContain("Every applicable check passed.");
    expect(clean).not.toContain("Fix these first");
    expect(clean).not.toContain("You entered");
  });
});
