import { Fragment, type ReactNode } from "react";
import { CATEGORIES, type Category } from "@/lib/checks/types";
import { formatScore, letterFor } from "@/lib/report/grade";
import { enteredDeepPath, FIX_SOURCE_TEXT, REPORT_TEXT } from "@/lib/report/words";
import type { ReportView } from "@/server/store";
import { formatWhen, hostOf, LABEL_TEXT, readinessFor, SITE_TYPE_SOURCE, SITE_TYPE_WORD, STATUS, toneClass } from "./present";
import { ImpostorSection } from "./ImpostorSection";
import { OwnershipSection } from "./OwnershipSection";
import { StatusGlyph } from "./StatusGlyph";

const SOURCE_TEXT = FIX_SOURCE_TEXT;

function Sparkle() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" focusable="false">
      <path d="M7 1l1.6 3.6L12 6l-3.4 1.4L7 11 5.4 7.4 2 6l3.4-1.4z" fill="none" strokeWidth="1.3" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * The report (Main.dc.html desktop, Phone.dc.html at 390 px). Every value comes from the stored scan.
 * `afterFixes` is placed right after "Fix these first": the scan page puts the PDF panel there (review 2026-11-20
 * rank 9, Decision 4b, D-102).
 */
export function Report({
  report,
  scannedAt,
  afterFixes,
  enteredUrl,
  saved,
}: {
  report: ReportView;
  scannedAt: string | null;
  afterFixes?: ReactNode;
  enteredUrl?: string;
  /** The saved example (PRD-06, D-161): its request counts are not known, and its heading says it is an example. */
  saved?: { label: string; pagesText: string; crawlNote: string };
}) {
  const { scorecard: card, fixList, crawl } = report;
  const counts = { pass: 0, partial: 0, fail: 0, "not-applicable": 0 };
  for (const c of card.checks) counts[c.status]++;
  const applicable = card.checks.length - counts["not-applicable"];
  const ready = readinessFor(card.overall);
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  // A path-scoped scan (PRD-07) is named by host plus scope, and its note replaces the deep-link note
  const scope = crawl.scope;
  const host = `${hostOf(report.finalUrl)}${scope ? scope.path : ""}`;
  // The visitor pasted a page that is not the home page: say which page this report is for (PRD-04 requirement 3)
  const deepPath = scope ? null : enteredDeepPath(enteredUrl, report.finalUrl);

  return (
    <>
      <section aria-label="Scan details" className="scan-details">
        <span className="scan-host">{host}</span>
        <span>
          Site type: <strong data-testid="site-type">{SITE_TYPE_WORD[card.siteType] ?? card.siteType}</strong> ({SITE_TYPE_SOURCE[card.siteTypeSource] ?? card.siteTypeSource})
        </span>
        <span>
          {saved ? saved.pagesText : <>{plural(crawl.pageRequests, "page request", "page requests")} (15 at most)</>}{scannedAt ? <> · {formatWhen(scannedAt)}</> : null}
        </span>
        <span>
          Scanned URL <code data-testid="final-url">{report.finalUrl}</code>
        </span>
      </section>
      {deepPath ? (
        <p className="callout note" data-testid="deep-link-note">
          <span className="callout-glyph" aria-hidden="true">
            i
          </span>
          <span>{REPORT_TEXT.deepLink(deepPath, report.finalUrl)}</span>
        </p>
      ) : null}
      {scope ? (
        <p className="callout note" data-testid="path-scope-note">
          <span className="callout-glyph" aria-hidden="true">
            i
          </span>
          <span>{REPORT_TEXT.pathScope(hostOf(report.finalUrl), scope.rootStatus, scope.path)}</span>
        </p>
      ) : null}

      <section aria-labelledby="score-h" className="score-card">
        <div className="score-main" data-testid="overall-score">
          <h1 id="score-h" className="score-h">
            {REPORT_TEXT.scoreHeading} <span className="score-host">
              {REPORT_TEXT.scoreFor(host)}
              {saved ? <> ({saved.label})</> : null}
            </span>
          </h1>
          <div className="score-line">
            <span className="overall-num">{formatScore(card.overall)}</span>
            {card.overall === null ? null : <span className="overall-outof">/ 100</span>}
          </div>
          <span className={`pill pill-lg tone-${ready.tone}`} data-testid="readiness">
            <StatusGlyph tone={ready.tone} />
            {ready.word}
          </span>
        </div>
        <div className="score-text">
          <p data-testid="score-summary">
            {applicable === 0
              ? "No check applied to this site, so there is nothing to score."
              : REPORT_TEXT.scoreSummary(counts.pass, applicable, counts.partial, counts.fail)}{" "}
            {fixList.items.length ? "Start with the first fix below." : ""}
          </p>
          {counts["not-applicable"] > 0 ? (
            <p className="meta">
              {plural(counts["not-applicable"], "check", "checks")} did not apply to this site and {counts["not-applicable"] === 1 ? "is" : "are"} left out of the score, not counted as{" "}
              {counts["not-applicable"] === 1 ? "a pass" : "passes"}.
            </p>
          ) : null}
        </div>
      </section>

      {/* PRD-09: only when the ownership questionnaire was answered and the flag is on; otherwise nothing at all */}
      {report.ownership ? <OwnershipSection summary={report.ownership} /> : null}

      <section aria-labelledby="cat-h" className="stack">
        <h2 id="cat-h" className="section-title">
          Score by category
        </h2>
        <ul className="categories">
          {(Object.keys(CATEGORIES) as Category[]).map((k) => {
            const v = card.categories[k];
            const letter = letterFor(v);
            const tone = toneClass(v);
            return (
              <li key={k} className="cat" data-testid={`category-${k}`} data-grade={letter}>
                {/* the name once, next to its grade (PRD-05 requirement 3; review 2026-11-20, DS-4: "A · Access" over "Access") */}
                <div className="cat-top">
                  <span className="cat-name">{CATEGORIES[k]}</span>
                  <span className="cat-grade-wrap">
                    <span className="sr-only">Grade </span>
                    <span className={`cat-grade fg-${tone}`}>{letter}</span>
                  </span>
                </div>
                <div className="cat-bar" aria-hidden="true">
                  <span className={`bg-${tone}`} style={{ width: `${v === null ? 0 : Math.max(0, Math.min(100, v))}%` }} />
                </div>
                <span className="cat-score">{v === null ? "No checks apply" : `${formatScore(v)} / 100 · ${readinessFor(v).word}`}</span>
              </li>
            );
          })}
        </ul>
        <p className="meta grade-key">Grades: A 90–100 · B 80–89 · C 70–79 · D 60–69 · F below 60.</p>
      </section>

      <section aria-labelledby="fixes-h" className="stack">
        <div className="fix-head">
          <h2 id="fixes-h" className="section-title">
            {fixList.items.length ? REPORT_TEXT.fixesHeading : REPORT_TEXT.noFixesHeading}
          </h2>
          {fixList.items.length ? (
            <span className="chip" data-testid="fix-source">
              <Sparkle />
              {SOURCE_TEXT[fixList.source]}
            </span>
          ) : null}
        </div>
        {fixList.items.length === 0 ? (
          <p className="callout good" data-testid="no-fixes">
            <span className="callout-glyph" aria-hidden="true">
              ✓
            </span>
            <span>{REPORT_TEXT.noFixesBody}</span>
          </p>
        ) : (
          <>
            <ol className="fixes" data-testid="fix-list">
              {fixList.items.map((f, i) => (
                <li key={f.checkId} className="card fix" data-check={f.checkId} data-source={f.source}>
                  <span className="fix-n" aria-hidden="true">
                    {i + 1}
                  </span>
                  <div className="fix-body">
                    <h3 className="fix-title">{f.title}</h3>
                    <p>{f.why}</p>
                    <p className="fix-how">
                      <strong>Fix:</strong> {f.how}
                    </p>
                    <p className="fix-ev">
                      {f.evidenceUrls.length ? (
                        <>
                          Evidence:{" "}
                          {f.evidenceUrls.map((u, i) => (
                            <Fragment key={u}>
                              {i > 0 ? " " : null}
                              <code className="code-chip">{u}</code>
                            </Fragment>
                          ))}{" "}
                          ·{" "}
                        </>
                      ) : null}
                      Check <span className="check-id">{f.checkId}</span>
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </>
        )}
      </section>

      {afterFixes}

      {/* PRD-08: only when the visitor ticked the box; a report without it reads as "not run" and shows nothing */}
      {report.citedSites ? <ImpostorSection summary={report.citedSites} /> : null}

      <section aria-labelledby="checks-h" className="stack">
        <h2 id="checks-h" className="section-title">
          Every check
        </h2>
        {/* keyboard-reachable scroll box: it scrolls sideways at 641-769 px, e.g. 200% zoom (review 2026-11-20, A11Y-1) */}
        <div className="table-wrap" tabIndex={0} role="group" aria-labelledby="checks-h">
          <table className="data checks" data-testid="checks">
            <thead>
              <tr>
                <th scope="col">Check</th>
                <th scope="col">Result</th>
                <th scope="col">Evidence</th>
              </tr>
            </thead>
            <tbody>
              {card.checks.map((c) => {
                const s = STATUS[c.status];
                return (
                  <tr key={c.id} data-check={c.id} data-status={c.status} className={c.status === "not-applicable" ? "check-na" : undefined}>
                    <td>
                      <div className="check-name">
                        <span>
                          {c.id} · {c.title}
                        </span>
                        {c.label ? <span className="check-label">{LABEL_TEXT[c.label] ?? c.label}</span> : null}
                      </div>
                    </td>
                    <td className="nowrap">
                      <span className={`pill tone-${s.tone}`}>
                        <StatusGlyph tone={s.tone} />
                        {s.word}
                      </span>
                    </td>
                    <td>
                      <ul className="evidence">
                        {c.evidence.map((e, i) => (
                          <li key={i}>
                            {e.detail}
                            {/* a real space before each code, not only CSS margin (review 2026-11-20, DS-2 / A11Y-2) */}
                            {e.url ? <> <code>{e.url}</code></> : null}
                            {/* selectors, line numbers and thresholds: behind a toggle that needs no JavaScript (PRD-04 requirement 4) */}
                            {e.technical || e.selector || e.line ? (
                              <details className="tech">
                                <summary>
                                  {REPORT_TEXT.details}
                                  <span className="sr-only">
                                    {" "}
                                    for {c.id}, item {i + 1}
                                  </span>
                                </summary>
                                <span>
                                  {e.technical}
                                  {e.selector ? <> <code>{e.selector}</code></> : null}
                                  {e.line ? <span className="meta"> line {e.line}</span> : null}
                                </span>
                              </details>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="crawl-h" className="stack crawl">
        <h2 id="crawl-h" className="section-title">
          How this site was read
        </h2>
        <p data-testid="crawl-summary">{saved ? saved.crawlNote : REPORT_TEXT.crawlSummary(crawl.pageRequests, crawl.assetRequests, crawl.blockedBrowserRequests)}</p>
        {/* Moved here from an amber callout above the fixes (PRD-04 requirement 8, D-143): still shown to the visitor (D-28), as a plain line */}
        {fixList.dropped.total > 0 ? <p data-testid="fix-dropped">{REPORT_TEXT.dropped(fixList.dropped.total)}</p> : null}
        {crawl.skipped.length ? (
          <ul>
            {crawl.skipped.map((s) => (
              // the closing line of a long list has no address, only a count (PRD-03, D-130)
              <li key={s.url || "more"}>{s.url ? <>Skipped <code>{s.url}</code>: {s.reason}</> : s.reason}</li>
            ))}
          </ul>
        ) : null}
        {crawl.notes.length ? (
          <ul>
            {crawl.notes.map((n, i) => (
              <li key={i}>{n}</li>
            ))}
          </ul>
        ) : null}
      </section>
    </>
  );
}
