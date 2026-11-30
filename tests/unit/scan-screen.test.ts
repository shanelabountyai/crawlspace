// PRD-03 requirement 9 (the page stops polling after the deadline) and requirement 7 (an expired report is a plain state, not an error).
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => undefined, refresh: () => undefined }) }));

import { ScanEnded } from "@/app/components/ScanEnded";
import { ScanForm } from "@/app/components/ScanForm";
import { scanScreen } from "@/app/components/scan-screen";
import { SCAN_SCREEN_TEXT } from "@/lib/report/words";
import { QUEUE_LIMIT, REPORT_RETENTION_DAYS, SCAN_DEADLINE_MS, SCAN_STALE_GRACE_MS } from "@/server/limits";

const T0 = Date.parse("2026-11-30T12:00:00Z");
const iso = (ms: number) => new Date(ms).toISOString();
const base = { report: null, expired: false, startedAt: null as string | null, createdAt: iso(T0) };

describe("which screen a scan gets", () => {
  it("running: progress until the deadline plus the grace minute, then the page stops waiting", () => {
    const scan = { ...base, status: "running" as const, startedAt: iso(T0 + 5_000) };
    const limit = SCAN_DEADLINE_MS + SCAN_STALE_GRACE_MS;
    expect(scanScreen(scan, T0 + 5_000)).toEqual({ screen: "progress", giveUpInMs: limit });
    expect(scanScreen(scan, T0 + 5_000 + limit - 1)).toEqual({ screen: "progress", giveUpInMs: 1 });
    expect(scanScreen(scan, T0 + 5_000 + limit)).toEqual({ screen: "stale" });
    expect(scanScreen(scan, T0 + 5_000 + 10 * limit)).toEqual({ screen: "stale" });
  });

  it("queued: waits for every scan that can be ahead of it (the queue of 5, each up to its deadline), then stops", () => {
    const scan = { ...base, status: "queued" as const };
    const limit = QUEUE_LIMIT * SCAN_DEADLINE_MS + SCAN_STALE_GRACE_MS;
    expect(scanScreen(scan, T0 + SCAN_DEADLINE_MS + SCAN_STALE_GRACE_MS)).toMatchObject({ screen: "progress" });
    expect(scanScreen(scan, T0 + limit - 1)).toEqual({ screen: "progress", giveUpInMs: 1 });
    expect(scanScreen(scan, T0 + limit)).toEqual({ screen: "stale" });
  });

  it("failed → stopped; done with a report → report; done and emptied by retention → expired", () => {
    expect(scanScreen({ ...base, status: "failed" }, T0)).toEqual({ screen: "stopped" });
    expect(scanScreen({ ...base, status: "done", report: {} as never }, T0 + 99 * SCAN_DEADLINE_MS)).toEqual({ screen: "report" });
    expect(scanScreen({ ...base, status: "done", expired: true }, T0)).toEqual({ screen: "expired" });
  });
});

describe("the two plain end states", () => {
  const render = (kind: "expired" | "stale") => renderToStaticMarkup(createElement(ScanEnded, { kind, url: "https://shop.example/a?b=<c>" }));

  it("expired: says the report has expired and to scan again, as a heading and a sentence, not as an error", () => {
    const out = render("expired");
    expect(out).toContain(`<h1 id="ended-h" class="title">${SCAN_SCREEN_TEXT.expired.title}</h1>`);
    expect(out).toContain(`Reports are kept for ${REPORT_RETENTION_DAYS} days.`); // the sentence and the limit stay equal
    expect(out).toContain("Scan the site again");
    expect(out).toContain('data-testid="scan-expired"');
    expect(out).not.toContain('role="alert"');
    expect(out).not.toMatch(/callout bad|✕/);
    expect(out).toContain("https://shop.example/a?b=&lt;c&gt;"); // the address, escaped
  });

  it("stale: says the scan did not finish and there is no report", () => {
    const out = render("stale");
    expect(out).toContain(SCAN_SCREEN_TEXT.stale.title);
    expect(out).toContain(SCAN_SCREEN_TEXT.stale.body);
    expect(out).toContain('data-testid="scan-stale"');
  });

  it("the scan form under them is prefilled with the address, so scanning again is one press", () => {
    const out = renderToStaticMarkup(createElement(ScanForm, { initialUrl: "https://shop.example/" }));
    expect(/<input[^>]*id="url"[^>]*>/.exec(out)![0]).toContain('value="https://shop.example/"');
    expect(renderToStaticMarkup(createElement(ScanForm, {}))).not.toMatch(/<input[^>]*id="url"[^>]*value=/);
  });
});
