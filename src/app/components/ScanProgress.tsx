"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { withBasePath } from "@/lib/base-path";
import { PROGRESS_TEXT } from "@/lib/report/words";

/**
 * Without JavaScript the progress page reloads itself every this many seconds (PRD-05 requirement 10, Shane
 * 2026-12-03: 10-15 s; D-60 had 3 s, amended by D-150). A "Check again" link reloads it at once.
 */
export const NO_JS_REFRESH_SECONDS = 12;

/**
 * Scan progress (Progress.dc.html, ScanOutcomes.dc.html). Polls the scan until it is done or failed, then re-renders
 * the server page. The app does not record pages while a scan runs (D-29), so the bar is indeterminate (D-50).
 */
export function ScanProgress({ id, status, host, giveUpInMs }: { id: string; status: "queued" | "running"; host: string; giveUpInMs?: number }) {
  const router = useRouter();
  useEffect(() => {
    let stop = false;
    // After the scan's deadline the server shows it as not finished; one last refresh, then no more polling (PRD-03 requirement 9).
    const giveUpAt = giveUpInMs === undefined ? Number.POSITIVE_INFINITY : performance.now() + giveUpInMs;
    const tick = async () => {
      if (performance.now() >= giveUpAt) {
        router.refresh();
        return;
      }
      try {
        const res = await fetch(withBasePath(`/api/scans/${id}`), { cache: "no-store" });
        const data = (await res.json()) as { status?: string };
        if (data.status && data.status !== status) {
          router.refresh();
          return;
        }
      } catch {
        // keep polling
      }
      if (!stop) timer = setTimeout(tick, 1500);
    };
    let timer = setTimeout(tick, 1500);
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [id, status, router, giveUpInMs]);

  const queued = status === "queued";
  return (
    <section className="stack" aria-labelledby="progress-h" data-testid="scan-progress">
      {/* Without JS the page reloads itself every 12 s, so "updates by itself" stays true, and says so with a link to
          check now (D-60 as amended by D-150; W3C F41 / WCAG 2.2.1: 3 s gave no time to read the page). */}
      <noscript>
        <meta httpEquiv="refresh" content={String(NO_JS_REFRESH_SECONDS)} />
        <p className="meta noscript-refresh">
          {PROGRESS_TEXT.noScriptRefresh(NO_JS_REFRESH_SECONDS)}{" "}
          <a className="btn btn-secondary" href={withBasePath(`/scans/${id}`)} data-testid="check-again">
            {PROGRESS_TEXT.checkAgain}
          </a>
        </p>
      </noscript>
      <p className="eyebrow">Scanning {host}</p>
      <h1 id="progress-h" className="title">
        {queued ? "Waiting for the scanner" : "Reading your site"}
      </h1>
      {/* Not a live region: the page-level "scan-announce" region already announces each change, and two regions
          read the same change twice (PRD-05 requirement 9; review 2026-11-20, A11Y-4) */}
      <div className="stack-sm">
        <p className="body-2">
          {queued
            ? "One scan runs at a time. Yours starts as soon as the one ahead finishes; this page updates by itself."
            : "We read up to 15 pages, one a second, so we never slow your site down. This usually takes under a minute; you can keep this tab in the background."}
        </p>
      </div>
      <div className="progress-track" role="progressbar" aria-label="Scan progress" aria-valuetext={queued ? "Waiting" : "Reading pages"}>
        <span className="progress-bar" />
      </div>
      <p className="meta">If robots.txt blocks CrawlspaceBot, we stop and show that as a result. It&apos;s a finding, not an error.</p>
    </section>
  );
}
