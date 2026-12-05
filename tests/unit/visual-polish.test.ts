// PRD-05 (review 2026-11-20 ranks 25, 26, 29, 31): markup-level checks for the presentation changes. Browser checks
// (sizes, rows, positions) are in e2e/visual-polish.spec.ts.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => undefined, refresh: () => undefined }) }));

import { Report } from "@/app/components/Report";
import { NO_JS_REFRESH_SECONDS, ScanProgress } from "@/app/components/ScanProgress";
import { StatusGlyph } from "@/app/components/StatusGlyph";
import { CATEGORIES } from "@/lib/checks/types";
import { fixtureAgents, fixtureSnapshot } from "@/lib/fixtures";
import { generateFixList } from "@/lib/fixlist";
import { PROGRESS_TEXT } from "@/lib/report/words";
import { scanSnapshot } from "@/lib/scan";
import type { ReportView } from "@/server/store";

async function reportHtml(name: string): Promise<string> {
  const card = scanSnapshot(fixtureSnapshot(name), { agents: fixtureAgents() });
  const view: ReportView = {
    finalUrl: card.url,
    siteType: card.siteType,
    rubricVersion: 1,
    overall: card.overall,
    scorecard: card,
    fixList: await generateFixList(card),
    crawl: { pageRequests: 6, assetRequests: 0, blockedBrowserRequests: 0, skipped: [], notes: [] },
  };
  return renderToStaticMarkup(createElement(Report, { report: view, scannedAt: null }));
}

describe("requirement 2: status glyphs are inline SVG, the word stays", () => {
  it("each of the four glyphs is a hidden, unfocusable SVG of the same box", () => {
    for (const tone of ["pass", "partial", "fail", "na"]) {
      const out = renderToStaticMarkup(createElement(StatusGlyph, { tone }));
      expect(out).toMatch(/^<svg [^>]*aria-hidden="true"/);
      expect(out).toContain('focusable="false"');
      expect(out).toContain(`data-glyph="${tone}"`);
      expect(out).toContain('width="14" height="14"');
    }
  });

  it("every status pill in the checks table and the readiness pill carry an SVG glyph and the word, and no text glyph", async () => {
    const html = await reportHtml("js-only-shop");
    const pills = [...html.matchAll(/<span class="pill[^"]*">([\s\S]*?)<\/span>(?=<\/td>|$|<\/div>)/g)].map((m) => m[1]!);
    expect(pills.length).toBeGreaterThan(5);
    for (const p of pills) {
      expect(p).toMatch(/<svg class="status-glyph"/);
      expect(p).not.toMatch(/[✓◐✕]/);
      expect(p.replace(/<svg[\s\S]*?<\/svg>/g, "")).toMatch(/^(Pass|Partial|Fail|Not applicable|Ready|Partly ready|Not ready|Nothing to score)$/);
    }
    expect(html).toMatch(/data-testid="readiness"><svg class="status-glyph"/);
  });
});

describe("requirement 3: category cards do not repeat the category name", () => {
  it("each card names its category once", async () => {
    const html = await reportHtml("good-shop");
    for (const [k, name] of Object.entries(CATEGORIES)) {
      const card = new RegExp(`data-testid="category-${k}"[\\s\\S]*?</li>`).exec(html)![0];
      expect(card.split(name).length - 1, k).toBe(1);
      expect(card).not.toContain(`${k} · `);
    }
  });
});

describe("requirements 9 and 10: progress page live region and the no-JS refresh (D-60 amended)", () => {
  const render = (status: "queued" | "running") => renderToStaticMarkup(createElement(ScanProgress, { id: "AAAAAAAAAAAAAAAA", status, host: "shop.test" }));

  it("the progress section has no live region of its own: the page-level scan-announce region is the only one", () => {
    for (const s of ["queued", "running"] as const) {
      const out = render(s);
      expect(out).not.toMatch(/role="status"|aria-live/);
    }
  });

  it(`without JavaScript the page reloads every ${NO_JS_REFRESH_SECONDS} s (10-15 s) and offers a "Check again" link to the same page`, () => {
    expect(NO_JS_REFRESH_SECONDS).toBeGreaterThanOrEqual(10);
    expect(NO_JS_REFRESH_SECONDS).toBeLessThanOrEqual(15);
    const out = render("running");
    const noscript = /<noscript>([\s\S]*?)<\/noscript>/.exec(out)![1]!;
    expect(noscript).toContain(`<meta http-equiv="refresh" content="${NO_JS_REFRESH_SECONDS}"/>`);
    expect(noscript).toMatch(new RegExp(`<a [^>]*href="/scans/AAAAAAAAAAAAAAAA"[^>]*>${PROGRESS_TEXT.checkAgain}</a>`));
    expect(noscript).toContain(PROGRESS_TEXT.noScriptRefresh(NO_JS_REFRESH_SECONDS));
    expect(out).not.toContain('content="3"');
  });
});
