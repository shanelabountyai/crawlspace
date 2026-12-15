import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BrandFooter, BrandHeader } from "@/app/components/BrandBar";
import { PdfGate } from "@/app/components/PdfGate";
import { hostOf, stopView } from "@/app/components/present";
import { Report } from "@/app/components/Report";
import { ScanEnded } from "@/app/components/ScanEnded";
import { ScanForm } from "@/app/components/ScanForm";
import { scanScreenNow } from "@/app/components/scan-screen";
import { ScanProgress } from "@/app/components/ScanProgress";
import { formatScore } from "@/lib/report/grade";
import { REPORT_TEXT, SCAN_SCREEN_TEXT, urlErrorText } from "@/lib/report/words";
import { brandCheckAvailable } from "@/server/answer-engines";
import { ownershipEnabled } from "@/server/ownership";
import { getLeadService, getScanService } from "@/server/scan-service";

export const dynamic = "force-dynamic";
const ROBOTS = { index: false, follow: false };

/** The tab title says the state, so a background tab shows when the report is ready (D-60). */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const scan = await (await getScanService()).store.get(id);
  if (!scan) return { title: "Report not found · Crawlspace", robots: ROBOTS };
  const host = hostOf(scan.url);
  const screen = scanScreenNow(scan).screen;
  const state =
    screen === "report" ? `Report ready: ${host}` : screen === "expired" ? `Report expired: ${host}` : screen === "progress" ? `Scanning ${host}…` : `Scan stopped: ${host}`;
  return { title: `${state} · Crawlspace by Lab Intelligence`, robots: ROBOTS };
}

export default async function ScanPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  const sp = await searchParams;
  const pdfError = urlErrorText(typeof sp.pdf === "string" ? sp.pdf : null); // fixed sentences only (D-61)
  const scan = await (await getScanService()).store.get(id);
  if (!scan) notFound();
  // Which screen: progress, stopped, report, or one of the two plain end states (expired report, scan that never finished; PRD-03)
  const view = scanScreenNow(scan);
  // The consent box is shown only when HubSpot lead capture is on (PRD-03 requirement 5)
  const hubspot = scan.status === "done" && scan.report ? (await getLeadService()).hubspotEnabled : false;
  // A stopped scan in plain words; robots.txt saying no is a finding about the site, not an error (D-62; PRD-04 requirement 5)
  const stop = scan.status === "failed" ? stopView(scan.error) : null;
  const announce =
    scan.status === "done" && scan.report
      ? `Report ready. Agent-readiness score ${formatScore(scan.report.scorecard.overall)} out of 100.`
      : view.screen === "expired"
        ? `${SCAN_SCREEN_TEXT.expired.title}.`
        : view.screen === "stale"
          ? `${SCAN_SCREEN_TEXT.stale.title}.`
          : scan.status === "failed"
            ? "The scan stopped."
            : scan.status === "running"
              ? "Scanning."
              : "Waiting for the scanner.";
  return (
    <>
      <BrandHeader
        action={
          <Link href="/" className="btn btn-secondary">
            Scan another site
          </Link>
        }
      />
      {/* One live region that survives the refresh from progress to report, so the change is announced (D-60). */}
      <p className="sr-only" role="status" aria-live="polite" data-testid="scan-announce">
        {announce}
      </p>
      <main id="main" className={view.screen === "progress" ? "page progress-page" : "page"} data-testid="scan-status" data-status={scan.status}>
        {view.screen === "progress" && (scan.status === "queued" || scan.status === "running") ? (
          <ScanProgress id={scan.id} status={scan.status} host={hostOf(scan.url)} giveUpInMs={view.giveUpInMs} />
        ) : null}
        {view.screen === "expired" || view.screen === "stale" ? (
          <>
            <ScanEnded kind={view.screen} url={scan.url} />
            <ScanForm initialUrl={scan.url} brandCheck={brandCheckAvailable()} ownership={ownershipEnabled()} />
          </>
        ) : null}
        {stop ? (
          <>
            <section className="stack" aria-labelledby="failed-h">
              <p className="eyebrow">{scan.url}</p>
              <h1 id="failed-h" className="title">
                {stop.title}
              </h1>
              {/* Plain sentence first; the stored reason, word for word, behind "Details" (PRD-04 requirement 4, D-62) */}
              <div className={`callout ${stop.tone === "finding" ? "mid" : "bad"}`} data-testid="scan-error" data-kind={stop.kind}>
                <span className="callout-glyph" aria-hidden="true">
                  {stop.tone === "finding" ? "◐" : "✕"}
                </span>
                <div className="callout-body">
                  {/* only the sentence is the alert; opening the toggle below does not re-announce it */}
                  <p role="alert">
                    {stop.lead ? <strong>{stop.lead} </strong> : null}
                    {stop.plain}
                  </p>
                  {stop.technical ? (
                    <details className="tech">
                      <summary>{REPORT_TEXT.details}</summary>
                      <p>
                        <code>{stop.technical}</code>
                      </p>
                    </details>
                  ) : null}
                </div>
              </div>
              {stop.tone === "finding" ? null : <p className="body-2">Nothing was scored. Scan it again below, or try another address.</p>}
            </section>
            {/* Prefilled with the address that was entered (PRD-04 requirement 6; review 2026-11-20, UX-11) */}
            <ScanForm initialUrl={scan.url} brandCheck={brandCheckAvailable()} ownership={ownershipEnabled()} />
          </>
        ) : null}
        {scan.status === "done" && scan.report ? (
          // The PDF panel sits just after "Fix these first" (review 2026-11-20 rank 9, Decision 4b, D-102).
          <Report report={scan.report} enteredUrl={scan.url} scannedAt={scan.report.scorecard.fetchedAt} afterFixes={<PdfGate id={scan.id} initialError={pdfError} hubspot={hubspot} ownership={!!scan.report.ownership} />} />
        ) : null}
      </main>
      <BrandFooter />
    </>
  );
}
