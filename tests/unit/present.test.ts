import { describe, expect, it } from "vitest";
import { formatWhen, hostOf, plainError, readinessFor, STATUS, stopView, toneClass } from "@/app/components/present";
import { fixtureAgents, fixtureSnapshot, listFixtures } from "@/lib/fixtures";
import { countOf, enteredDeepPath, pdfErrorCode, REPORT_TEXT, scanErrorCode, URL_ERRORS, urlErrorText } from "@/lib/report/words";
import { scanSnapshot } from "@/lib/scan";
import { STATUSES } from "@/lib/rules";

// Design pass (D-48..D-53): presentation words only; the letter bands stay those of D-34.
describe("report presentation helpers", () => {
  it("every check status has a word, a glyph and a tone (word → glyph → colour)", () => {
    for (const s of STATUSES) {
      expect(STATUS[s].word.length, s).toBeGreaterThan(1);
      expect(STATUS[s].glyph.length, s).toBe(1);
      expect(STATUS[s].tone, s).toMatch(/^(pass|partial|fail|na)$/);
    }
  });

  it("readiness follows the D-34 letter tone at the band edges", () => {
    expect(readinessFor(80).word).toBe("Ready");
    expect(readinessFor(79.9).word).toBe("Partly ready");
    expect(readinessFor(60).word).toBe("Partly ready");
    expect(readinessFor(59.9).word).toBe("Not ready");
    expect(readinessFor(null).word).toBe("Nothing to score");
    expect(toneClass(95)).toBe("good");
    expect(toneClass(0)).toBe("bad");
  });

  it("refusals read as plain words and keep the server's reason verbatim", () => {
    expect(plainError("refused: 127.0.0.1 is a private, loopback, link-local or reserved address")).toEqual({
      lead: "Not scanned.",
      detail: "We only scan public websites, so we didn't connect to it. (127.0.0.1 is a private, loopback, link-local or reserved address)",
    });
    expect(plainError("refused: scheme file: is not allowed (http/https only)").detail).toContain("Use an address that starts with http:// or https://.");
    expect(plainError("refused: not a valid URL").detail).toContain("try one like yourstore.com");
    expect(plainError("refused: robots.txt disallows CrawlspaceBot from /; not scanning").detail).toBe("robots.txt disallows CrawlspaceBot from /; not scanning.");
    expect(plainError("scan failed: boom").lead).toBe("The scan failed.");
    expect(plainError("enter a website address")).toEqual({ lead: "", detail: "Enter a website address." });
  });

  it("dates render in UTC with a fixed locale, so server and browser agree", () => {
    expect(formatWhen("2026-11-18T16:05:00.000Z")).toBe("Nov 18, 2026, 4:05 PM UTC");
    expect(formatWhen(null)).toBe("");
    expect(hostOf("http://goodshop.test:7911/")).toBe("goodshop.test:7911");
    expect(hostOf("not a url")).toBe("not a url");
  });
});

describe("URL error codes (D-61)", () => {
  it("map service failures to codes and codes to fixed sentences; unknown text never reaches the page", () => {
    expect(pdfErrorCode(400)).toBe("pdf-email");
    expect(pdfErrorCode(429)).toBe("pdf-busy");
    expect(pdfErrorCode(409)).toBe("pdf-not-ready");
    expect(scanErrorCode(400, "refused: 10.0.0.1 is a private address")).toBe("scan-refused");
    expect(scanErrorCode(400, "enter a website address")).toBe("scan-empty");
    expect(scanErrorCode(429, "the scanner is busy; try again in a minute")).toBe("scan-busy");
    expect(urlErrorText("pdf-email")).toBe(URL_ERRORS["pdf-email"]);
    expect(urlErrorText("Your account is suspended. Call 555-0100")).toBe(URL_ERRORS.failed);
    expect(urlErrorText(null)).toBeNull();
  });
});

// PRD-04 requirements 4, 5 and 10 (acceptance 5): a stopped scan in plain words, the stored reason kept for "Details".
describe("stopped-scan wording (PRD-04)", () => {
  const cases = [
    ["refused: robots.txt disallows CrawlspaceBot from /; not scanning", "robots-all", "This site asks crawlers not to read it"],
    ["refused: robots.txt disallows CrawlspaceBot by name from /; not scanning", "robots-bot", "This site's robots.txt blocks CrawlspaceBot"],
    ["refused: robots.txt disallows CrawlspaceBot from /shop/home; not scanning", "robots-path", "This site's robots.txt blocks the page its address leads to"],
    ["refused: robots.txt returned 503; treating as disallow-all and not scanning", "robots-error", "This site's robots.txt could not be loaded"],
    ["refused: robots.txt could not be read (the connection was refused); treating as disallow-all and not scanning", "robots-unreadable", "This site's robots.txt could not be read"],
    ["refused: robots.txt on b.test (the home page redirects there) returned 500; treating as disallow-all and not scanning", "robots-error", "This site's robots.txt could not be loaded"],
    ["refused: robots.txt on b.test (the home page redirects there) disallows CrawlspaceBot by name from /; not scanning", "robots-bot", "This site's robots.txt blocks CrawlspaceBot"],
  ] as const;

  it("acceptance 5: each robots.txt case gets its own title; all are findings; the operator sees 'Stopped: robots.txt'", () => {
    for (const [error, kind, title] of cases) {
      const v = stopView(error);
      expect([v.kind, v.title], error).toEqual([kind, title]);
      expect(v.tone).toBe("finding");
      expect(v.operator).toBe("Stopped: robots.txt");
      // D-62: the reason is kept word for word, for the Details toggle
      expect(v.technical!.toLowerCase()).toBe(`${error.replace("refused: ", "")}.`.toLowerCase());
      expect(v.plain).not.toMatch(/disallow-all|\bGET\b|HTTP\/|ECONN|ENOTFOUND/);
    }
    expect(new Set(cases.map(([e]) => stopView(e).title)).size).toBe(5);
  });

  it("only the 'every crawler' case says AI agents are kept out; the by-name case says the rule is about this scanner only", () => {
    expect(stopView(cases[0][0]).plain).toMatch(/AI agents that obey it cannot read this site either unless the file lets them in by name/);
    expect(stopView(cases[1][0]).plain).toMatch(/says nothing about other crawlers or AI agents/);
    for (const i of [1, 2, 3, 4]) expect(stopView(cases[i]![0]).plain).not.toMatch(/cannot read this site either/);
    expect(stopView(cases[3][0]).plain).toContain("HTTP 503");
  });

  it("other stops: a plain sentence first, raw codes and guard terms only in `technical`", () => {
    expect(stopView("refused: the home page https://x.test/ answered HTTP 404; not scanning")).toMatchObject({ kind: "home-status", title: "This scan stopped", lead: "Not scanned.", plain: "The home page answered with an error (HTTP 404), so there was nothing to score.", operator: "Failed" });
    expect(stopView("refused: could not fetch the home page: home page https://x.test/ failed: no answer in time")).toMatchObject({ kind: "unreachable", plain: "We could not reach the site's home page.", technical: "could not fetch the home page: home page https://x.test/ failed: no answer in time." });
    const guard = stopView("refused: 10.0.0.1 is a private, loopback, link-local or reserved address");
    expect(guard).toMatchObject({ kind: "refused", plain: "We only scan public websites, so we didn't connect to it.", technical: "10.0.0.1 is a private, loopback, link-local or reserved address." });
    expect(guard.plain).not.toMatch(/loopback|link-local/);
    expect(stopView("refused: could not resolve nosuch.test").plain).toBe("Check the address; try one like yourstore.com.");
    expect(stopView("refused: scheme ftp: is not allowed (http/https only)").plain).toBe("Use an address that starts with http:// or https://.");
    expect(stopView("scan failed: It took too long and was stopped")).toMatchObject({ kind: "failed", lead: "The scan failed.", plain: "It took too long and was stopped.", technical: null });
    expect(stopView("scan failed: Something went wrong on our side")).toMatchObject({ plain: "Something went wrong on our side.", technical: null });
    expect(stopView("interrupted: the server restarted before this scan finished; run it again")).toMatchObject({ kind: "other", plain: "Interrupted: the server restarted before this scan finished; run it again.", technical: null });
    expect(stopView("enter a website address")).toMatchObject({ lead: "", plain: "Enter a website address." });
    expect(stopView(null).plain).toBe("The scan did not finish.");
  });

  it("counts are pluralised and the deep-link path is found only when the entered address is not the home page", () => {
    expect(REPORT_TEXT.crawlSummary(1, 1, 1)).toBe("1 page request and 1 script request, all GET, at most one per second, as CrawlspaceBot; 1 other browser request blocked.");
    expect(REPORT_TEXT.crawlSummary(7, 0, 2)).toBe("7 page requests and 0 script requests, all GET, at most one per second, as CrawlspaceBot; 2 other browser requests blocked.");
    expect(REPORT_TEXT.dropped(1)).toBe("1 AI suggestion was dropped because it cited a check or page that is not in this scan.");
    expect(REPORT_TEXT.dropped(3)).toMatch(/^3 AI suggestions were dropped because they cited/);
    expect(countOf(1, "check", "checks")).toBe("1 check");
    expect(enteredDeepPath("https://shop.test/")).toBeNull();
    expect(enteredDeepPath("https://shop.test")).toBeNull();
    expect(enteredDeepPath("https://shop.test/#top")).toBeNull();
    expect(enteredDeepPath("https://shop.test/p/1?x=2#y")).toBe("/p/1?x=2");
    expect(enteredDeepPath("https://shop.test/?utm=1")).toBe("/?utm=1");
    expect(enteredDeepPath("not a url")).toBeNull();
    expect(REPORT_TEXT.deepLink("/p/1", "https://shop.test/")).toBe("You entered /p/1. Crawlspace scores a site from its home page, so this report is for https://shop.test/.");
  });

  it("no evidence sentence on any fixture says '(s)', 'rules/agents.json', 'TTFB' or 'raw HTML'; the technical part carries the terms", () => {
    let technical = 0;
    for (const name of listFixtures()) {
      const card = scanSnapshot(fixtureSnapshot(name), { agents: [] });
      const withAgents = scanSnapshot(fixtureSnapshot(name), { agents: fixtureAgents() });
      for (const c of [...card.checks, ...withAgents.checks])
        for (const e of c.evidence) {
          for (const banned of ["(s)", "rules/agents.json", "TTFB", "raw HTML"]) expect(e.detail, `${name} ${c.id}`).not.toContain(banned);
          if (e.technical) technical++;
        }
    }
    expect(technical).toBeGreaterThan(20);
  });
});
