import { PDFDocument, StandardFonts } from "pdf-lib";
import { CATEGORIES, type Category, type Evidence } from "../checks/types";
import { BRAND } from "../report/brand";
import { formatScore } from "../report/grade";
import { drawFrame, drawScoreBox, INK_2, MUTED, pdfFileName, pdfSafe, STATUS_TEXT, STATUS_TONE, TONES, Writer } from "../report/pdf";
import { enteredDeepPath, FIX_SOURCE_TEXT, formatWhen, REPORT_TEXT, SITE_TYPE_SOURCE, SITE_TYPE_WORD } from "../report/words";
import type { AuditDiff, CheckChange } from "./diff";
import type { AuditReport, Finding } from "./model";
import { AUDIT_TEXT as T, signed } from "./words";

/** Evidence items printed per finding; the rest are counted. The saved scan keeps them all (up to its own clip). */
export const EVIDENCE_PRINTED = 10;

const where = (e: Evidence) => [e.url, e.technical, e.selector, e.line ? `line ${e.line}` : ""].filter(Boolean).join(" · ");
const statusWord = (s: CheckChange["before"]) => (s === null ? "not checked" : s === "not-applicable" ? T.notApplicable : STATUS_TEXT[s]);

/**
 * The client audit (D-213): the same drawing code, brand and tokens as the free report's PDF (D-37), in a fixed order
 * of sections. Pure: no network, no clock, so the same scan gives the same bytes.
 */
export async function renderAuditPdf(audit: AuditReport): Promise<Uint8Array> {
  const { record, findings, plan, counts, diff } = audit;
  const { scorecard: card, crawl, fixList } = record;
  const doc = await PDFDocument.create();
  const stamp = new Date(card.fetchedAt);
  doc.setTitle(pdfSafe(`${T.tagline}: ${card.url}`));
  doc.setAuthor(BRAND.company);
  doc.setSubject(T.tagline);
  doc.setCreator(pdfSafe(BRAND.wordmark));
  doc.setProducer("Crawlspace (pdf-lib)");
  doc.setCreationDate(stamp);
  doc.setModificationDate(stamp);
  const w = new Writer(doc, await doc.embedFont(StandardFonts.Helvetica), await doc.embedFont(StandardFonts.HelveticaBold));

  w.text(card.url, { size: 18, bold: true, gap: 4 });
  w.text(`Scanned ${formatWhen(card.fetchedAt)} · site type ${SITE_TYPE_WORD[card.siteType]} (${SITE_TYPE_SOURCE[card.siteTypeSource]})`, { size: 9, color: MUTED, gap: 6 });
  const deepPath = crawl.scope ? null : enteredDeepPath(record.enteredUrl, card.url);
  if (crawl.scope) w.text(REPORT_TEXT.pathScope(new URL(card.url).host, crawl.scope.rootStatus, crawl.scope.path), { size: 9, color: MUTED });
  if (deepPath) w.text(REPORT_TEXT.deepLink(deepPath, card.url), { size: 9, color: MUTED });

  // Summary
  w.heading(T.summary);
  drawScoreBox(w, card);
  w.text(T.grades, { size: 8, color: MUTED, gap: 6 });
  const applicable = counts.pass + counts.partial + counts.fail;
  w.text(applicable ? REPORT_TEXT.scoreSummary(counts.pass, applicable, counts.partial, counts.fail) : T.nothingScored, { gap: 6 });
  if (crawl.rendered === false) w.text(T.notRendered, { bold: true, gap: 6 });
  if (findings.length) {
    w.text(T.startWith, { size: 11, bold: true });
    for (const f of findings.slice(0, 3)) w.text(`${f.rank}. ${f.fix.title}`, { indent: 10 });
  } else if (applicable) {
    w.text(T.nothingFound);
  }

  if (diff) drawDiff(w, diff);

  // Findings
  if (findings.length) {
    w.ensure(170); // the heading stays with its first finding
    w.heading(T.findings);
    w.text(T.findingsIntro, { size: 9, color: MUTED, gap: 6 });
    for (const f of findings) drawFinding(w, f);

    // Fix plan
    w.ensure(150);
    w.heading(T.plan);
    w.text(`${T.planIntro} ${FIX_SOURCE_TEXT[fixList.source]}.`, { size: 9, color: MUTED, gap: 8 });
    drawPlan(w, T.quick, plan.quick, T.noQuick);
    drawPlan(w, T.larger, plan.larger, T.noLarger);
  }

  // Every check, one line each
  w.heading(T.everyCheck);
  for (const c of card.checks) {
    const label = c.label ? ` (${c.label})` : "";
    row(w, `${c.id}  ${c.title}${label}`, c.status === "not-applicable" ? T.notApplicable : STATUS_TEXT[c.status], TONES[STATUS_TONE[c.status]]);
    if (c.status === "not-applicable") for (const e of c.evidence) w.text(e.detail, { size: 8.5, color: MUTED, indent: 24, gap: 1 });
  }

  // Method and limits
  w.heading(T.method);
  w.text(T.methodRead, { size: 9.5, gap: 4 });
  w.text(REPORT_TEXT.crawlSummary(crawl.pageRequests, crawl.assetRequests, crawl.blockedBrowserRequests), { size: 9.5, gap: 4 });
  w.text(T.methodScore, { size: 9.5, gap: 6 });
  if (fixList.dropped.total > 0) w.text(REPORT_TEXT.dropped(fixList.dropped.total), { size: 9.5, gap: 6 });
  w.text(T.pagesRead, { size: 9.5, bold: true });
  for (const p of record.pages) w.text(`${p.url} (${p.kind}, HTTP ${p.status})`, { size: 8.5, color: MUTED, indent: 10, gap: 0 });
  for (const s of crawl.skipped) w.text(s.url ? `skipped ${s.url}: ${s.reason}` : s.reason, { size: 8.5, color: MUTED, indent: 10, gap: 0 });
  for (const n of crawl.notes) w.text(n, { size: 8.5, color: MUTED, indent: 10, gap: 0 });
  w.y -= 8;
  w.ensure(60);
  w.text(T.limits, { size: 11, bold: true, gap: 3 });
  for (const l of T.limitItems) w.text(`- ${l}`, { size: 9.5, indent: 10 });

  drawFrame(w, { finalUrl: card.url }, T.tagline);
  return doc.save({ useObjectStreams: false });
}

/** A line of text with a word at the right margin. */
function row(w: Writer, text: string, right: string, color = MUTED) {
  w.ensure(16);
  const page = w.page;
  const top = w.y;
  w.text(text, { size: 9.5, gap: 1 });
  const size = 9.5;
  page.drawText(right, { x: page.getWidth() - 50 - w.bold.widthOfTextAtSize(right, size), y: top - size * 1.35, size, font: w.bold, color });
}

function drawFinding(w: Writer, f: Finding) {
  const c = f.check;
  w.ensure(80);
  w.text(`${f.rank}. ${f.fix.title}`, { size: 11.5, bold: true, gap: 1 });
  w.text(STATUS_TEXT[c.status], { size: 9, bold: true, color: TONES[STATUS_TONE[c.status]], indent: 14, gap: 0 });
  w.text(`${CATEGORIES[c.category]} · check ${c.id}: ${c.title}${c.label ? ` (${c.label})` : ""} · weight ${c.weight}`, { size: 8.5, color: MUTED, indent: 14, gap: 3 });
  w.text(f.why, { indent: 14, color: INK_2, gap: 3 });
  w.text(T.evidence, { size: 9, bold: true, indent: 14, gap: 0 });
  for (const e of f.evidence.slice(0, EVIDENCE_PRINTED)) {
    const at = where(e);
    w.text(`- ${e.detail}${at ? ` (${at})` : ""}`, { indent: 20, size: 8.5, gap: 0 });
  }
  const more = f.evidence.length - EVIDENCE_PRINTED;
  if (more > 0) w.text(T.moreEvidence(more), { indent: 20, size: 8.5, color: MUTED, gap: 0 });
  w.y -= 12;
}

function drawPlan(w: Writer, heading: string, items: Finding[], none: string) {
  w.ensure(60);
  w.text(heading, { size: 12, bold: true, gap: 4 });
  if (!items.length) w.text(none, { color: MUTED });
  items.forEach((f, i) => {
    w.ensure(44);
    w.text(`${i + 1}. ${f.fix.title} (${T.forFinding(f.rank)})`, { bold: true, indent: 6, gap: 1 });
    w.text(f.fix.how, { indent: 20, gap: 6 });
  });
  w.y -= 8;
}

function drawDiff(w: Writer, d: AuditDiff) {
  w.heading(T.changed(formatWhen(d.beforeAt)));
  w.text(T.overallChange(d.overall.before, d.overall.after, d.overall.change), { bold: true, gap: 3 });
  const moved = (Object.keys(CATEGORIES) as Category[]).filter((k) => d.categories[k].before !== d.categories[k].after);
  w.text(
    moved.length
      ? `${T.categoryChanges} ${moved.map((k) => { const c = d.categories[k]; return `${CATEGORIES[k]} ${formatScore(c.before)} to ${formatScore(c.after)}${c.change === null ? "" : ` (${signed(c.change)})`}`; }).join("; ")}.`
      : T.noCategoryChange,
    { size: 9.5, gap: 6 },
  );
  for (const c of d.caveats) w.text(T.caveat[c], { size: 9.5, bold: true, gap: 4 });
  const group = (heading: string, items: CheckChange[], always = false) => {
    if (!items.length && !always) return;
    w.ensure(32);
    w.text(`${heading} (${items.length})`, { size: 10.5, bold: true, gap: 1 });
    if (!items.length) w.text(T.none, { size: 9.5, color: MUTED, indent: 10 });
    for (const c of items) w.text(`- ${c.title} [${c.checkId}]: ${c.before === c.after ? statusWord(c.after) : `${statusWord(c.before)} to ${statusWord(c.after)}`}`, { size: 9.5, indent: 10, gap: 0 });
    w.y -= 5;
  };
  group(T.fixed, d.fixed, true);
  group(T.improved, d.improved);
  group(T.added, d.added, true);
  group(T.worse, d.worse);
  group(T.open, d.open);
  group(T.notComparable, d.notComparable);
  w.text(T.diffLimit, { size: 8.5, color: MUTED });
}

/** `agent-readiness-audit-shop.example-2026-11-18.pdf`; the host and day are cut as for the free report's file. */
export function auditFileName(finalUrl: string, fetchedAt: string): string {
  return pdfFileName(finalUrl, fetchedAt).replace(/^crawlspace-/, "agent-readiness-audit-");
}
