import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { CATEGORIES, type Category } from "../checks/types";
import type { FixList } from "../fixlist/types";
import { classifyRecord, classifyUrl, loadPanel, type ImpostorRecord } from "../impostor";
import { OWNERSHIP_QUESTIONS, PILLAR_NAME, PILLARS, scoreOwnership, type OwnershipRecord, type OwnershipSummary } from "../ownership";
import type { Scorecard } from "../scan";
import { EVIDENCE_DETAIL_MAX_CHARS } from "@/server/limits"; // numbers only, no server code
import { BRAND } from "./brand";
import { formatScore, gradeTone, letterFor, type Tone } from "./grade";
import { LIGHT_TOKENS } from "./tokens";
import { enteredDeepPath, FIX_SOURCE_TEXT, formatWhen, impostorOutcome, IMPOSTOR_TEXT, OWNERSHIP_TEXT, REPORT_TEXT, SITE_TYPE_SOURCE, SITE_TYPE_WORD } from "./words";

/**
 * PDF export of a stored report (D-37): pdf-lib with the standard Helvetica fonts, drawn from the same data the
 * report page shows. Pure: no network, no clock (dates come from the scan), so the same report gives the same bytes.
 */
export interface PdfReportInput {
  finalUrl: string;
  /** The address as the visitor entered it; when it was not the home page the PDF says so, like the report page (PRD-04 requirement 3). */
  enteredUrl?: string;
  scorecard: Scorecard;
  fixList: FixList;
  crawl: { pageRequests: number; assetRequests: number; blockedBrowserRequests: number; skipped: { url: string; reason: string }[]; notes: string[]; scope?: { path: string; rootStatus: number } };
  /** The impostor check's stored record (PRD-08); absent or null → no section, as on the report page. */
  impostor?: ImpostorRecord | null;
  /** The ownership questionnaire (PRD-09): its stored answers and the summary the page shows. Absent → no section. */
  ownership?: { record: OwnershipRecord; summary: OwnershipSummary } | null;
}

const PAGE_W = 595.28; // A4
const PAGE_H = 841.89;
const MARGIN = 50;
const CONTENT_W = PAGE_W - 2 * MARGIN;
const BAND_H = 44; // dark header band (PdfReport.dc.html)
const TOP = PAGE_H - BAND_H - 22; // below the running header
const BOTTOM = MARGIN + 34; // above the footer

/** Design tokens (docs/design/Tokens.dc.html, light), the same values as globals.css (PRD-05 requirement 6). */
const hex = (h: string) => rgb(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255);
const INK = hex(LIGHT_TOKENS.ink);
export const INK_2 = hex(LIGHT_TOKENS.ink2);
export const MUTED = hex(LIGHT_TOKENS.muted);
const LINE = hex(LIGHT_TOKENS.line);
const BAND = hex(LIGHT_TOKENS.panel);
const BAND_ACCENT = hex(LIGHT_TOKENS.panelAction);
const BAND_MUTED = hex(LIGHT_TOKENS.panelMuted);
const WHITE = hex(LIGHT_TOKENS.surface);
export const TONES: Record<Tone, ReturnType<typeof rgb>> = {
  good: hex(LIGHT_TOKENS.passFg),
  mid: hex(LIGHT_TOKENS.partialFg),
  bad: hex(LIGHT_TOKENS.failFg),
  na: hex(LIGHT_TOKENS.naFg),
};
/** "65.1 / 100", as the web page writes it (PRD-05 requirement 6; review 2026-11-20, DS-9). */
export const outOf100 = (score: number | null) => (formatScore(score) === "n/a" ? "n/a" : `${formatScore(score)} / 100`);
const READINESS: Record<Tone, string> = { good: "Ready", mid: "Partly ready", bad: "Not ready", na: "Nothing to score" };
export const STATUS_TEXT = { pass: "Pass", partial: "Partial", fail: "Fail", "not-applicable": "N/A" } as const;
export const STATUS_TONE = { pass: "good", partial: "mid", fail: "bad", "not-applicable": "na" } as const;

const REPLACEMENTS: [RegExp, string][] = [
  [/[‘’‚′]/g, "'"],
  [/[“”„″]/g, '"'],
  [/[–—−]/g, "-"],
  [/…/g, "..."],
  [/→/g, "->"],
  [/←/g, "<-"],
  [/≤/g, "<="],
  [/≥/g, ">="],
  [/•/g, "-"],
  [/[   ]/g, " "],
  [/[\t\r\n]+/g, " "],
];

/** Standard PDF fonts only encode Latin-1-ish text; anything else becomes `?` instead of throwing (D-37). */
export function pdfSafe(text: string): string {
  let t = text;
  for (const [re, to] of REPLACEMENTS) t = t.replace(re, to);
  return t.replace(/[^\x20-\x7E\xA1-\xFF]/g, "?");
}

/** Split text into lines that fit `width` at `size`. Long unbroken tokens (URLs) are cut by character. */
export function wrapText(text: string, font: PDFFont, size: number, width: number): string[] {
  const words = pdfSafe(text).split(" ").filter((w) => w.length > 0);
  const lines: string[] = [];
  let line = "";
  const fits = (s: string) => font.widthOfTextAtSize(s, size) <= width;
  for (let word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (fits(candidate)) {
      line = candidate;
      continue;
    }
    if (line) lines.push(line);
    line = "";
    while (!fits(word)) {
      // Longest prefix (at least 1 char) that fits, by binary search: widths only grow with length, so this cuts at the
      // same place as the old one-character-at-a-time loop without its cubic cost (review 2026-11-20, CQ-4).
      let lo = 1;
      let hi = word.length - 1;
      while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2);
        if (fits(word.slice(0, mid))) lo = mid;
        else hi = mid - 1;
      }
      const n = Math.max(1, lo);
      lines.push(word.slice(0, n));
      word = word.slice(n);
    }
    line = word;
  }
  if (line) lines.push(line);
  return lines.length ? lines : [""];
}

/** Draws text down A4 pages. Shared with the client audit PDF (src/lib/audit/pdf.ts, D-213), so both documents look alike. */
export class Writer {
  page!: PDFPage;
  y = TOP;
  readonly pages: PDFPage[] = [];
  constructor(
    readonly doc: PDFDocument,
    readonly font: PDFFont,
    readonly bold: PDFFont,
  ) {
    this.newPage();
  }

  newPage() {
    this.page = this.doc.addPage([PAGE_W, PAGE_H]);
    this.pages.push(this.page);
    this.y = TOP;
  }

  ensure(height: number) {
    if (this.y - height < BOTTOM) this.newPage();
  }

  text(text: string, opts: { size?: number; bold?: boolean; color?: ReturnType<typeof rgb>; indent?: number; gap?: number } = {}) {
    const size = opts.size ?? 10;
    const font = opts.bold ? this.bold : this.font;
    const indent = opts.indent ?? 0;
    const lh = size * 1.35;
    for (const line of wrapText(text, font, size, CONTENT_W - indent)) {
      this.ensure(lh);
      this.y -= lh;
      this.page.drawText(line, { x: MARGIN + indent, y: this.y, size, font, color: opts.color ?? INK });
    }
    this.y -= opts.gap ?? 2;
  }

  /** "Fix: text" with the label in bold and the text regular, wrapped as one paragraph (PRD-05 requirement 6). */
  labelled(label: string, text: string, opts: { size?: number; indent?: number; gap?: number } = {}) {
    const size = opts.size ?? 10;
    const indent = opts.indent ?? 0;
    const lh = size * 1.35;
    // wrap with the regular font, leaving room for the bold label being a little wider than the regular one
    const extra = this.bold.widthOfTextAtSize(label, size) - this.font.widthOfTextAtSize(label, size);
    wrapText(`${label} ${text}`, this.font, size, CONTENT_W - indent - Math.max(0, extra)).forEach((line, i) => {
      this.ensure(lh);
      this.y -= lh;
      const x = MARGIN + indent;
      if (i === 0 && line.startsWith(label)) {
        this.page.drawText(label, { x, y: this.y, size, font: this.bold, color: INK });
        const rest = line.slice(label.length);
        if (rest) this.page.drawText(rest, { x: x + this.bold.widthOfTextAtSize(label, size), y: this.y, size, font: this.font, color: INK });
      } else {
        this.page.drawText(line, { x, y: this.y, size, font: this.font, color: INK });
      }
    });
    this.y -= opts.gap ?? 2;
  }

  heading(text: string) {
    this.ensure(40);
    this.y -= 14;
    this.text(text, { size: 15, bold: true, color: INK, gap: 6 }); // the web's section headings are ink, not accent
  }

  /** A divider between checks; none at the top of a page, where it would only separate the page header (DS-9). */
  rule() {
    this.ensure(10);
    if (this.y >= TOP) return;
    this.y -= 4;
    this.page.drawLine({ start: { x: MARGIN, y: this.y }, end: { x: PAGE_W - MARGIN, y: this.y }, thickness: 0.5, color: LINE });
    this.y -= 6;
  }
}

/** The header band and footer on every page; call it last, when the page count is known. */
export function drawFrame(w: Writer, input: { finalUrl: string }, tagline: string = BRAND.tagline) {
  const total = w.pages.length;
  w.pages.forEach((page, i) => {
    page.drawRectangle({ x: 0, y: PAGE_H - BAND_H, width: PAGE_W, height: BAND_H, color: BAND });
    const baseline = PAGE_H - BAND_H / 2 - 4;
    // "Lab Intelligence / Crawlspace", as on the web header (PdfReport.dc.html)
    page.drawText(pdfSafe(BRAND.company), { x: MARGIN, y: baseline, size: 11, font: w.bold, color: WHITE });
    const trail = ` / ${BRAND.product}`;
    page.drawText(trail, { x: MARGIN + w.bold.widthOfTextAtSize(pdfSafe(BRAND.company), 11), y: baseline, size: 11, font: w.bold, color: BAND_ACCENT });
    const right = pdfSafe(tagline);
    page.drawText(right, { x: PAGE_W - MARGIN - w.font.widthOfTextAtSize(right, 9), y: baseline, size: 9, font: w.font, color: BAND_MUTED });

    page.drawLine({ start: { x: MARGIN, y: MARGIN + 22 }, end: { x: PAGE_W - MARGIN, y: MARGIN + 22 }, thickness: 0.5, color: LINE });
    const host = wrapText(input.finalUrl, w.font, 8, CONTENT_W - 80)[0] ?? "";
    page.drawText(pdfSafe(`${BRAND.wordmark} · ${BRAND.address}`), { x: MARGIN, y: MARGIN + 10, size: 8, font: w.font, color: MUTED });
    page.drawText(host, { x: MARGIN, y: MARGIN, size: 8, font: w.font, color: MUTED });
    const num = `Page ${i + 1} of ${total}`;
    page.drawText(num, { x: PAGE_W - MARGIN - w.font.widthOfTextAtSize(num, 8), y: MARGIN, size: 8, font: w.font, color: MUTED });
  });
}

/** The overall score, its readiness word and the category grades in one box. */
export function drawScoreBox(w: Writer, card: Scorecard) {
  // Overall: score box (PdfReport.dc.html). The readiness word follows the D-34 letter tone.
  w.ensure(90);
  const boxTop = w.y;
  w.y -= 12;
  w.text("AGENT-READINESS SCORE", { size: 8.5, bold: true, color: MUTED, gap: 0, indent: 14 });
  const tone = gradeTone(letterFor(card.overall));
  w.text(outOf100(card.overall), { size: 30, bold: true, color: INK, gap: 2, indent: 14 });
  w.text(READINESS[tone], { size: 11, bold: true, color: TONES[tone], gap: 10, indent: 14 });
  // Category grades in a two-column grid inside the box, right of the score
  const cats = Object.keys(CATEGORIES) as Category[];
  const gx = MARGIN + 190;
  const colW = (CONTENT_W - 190 - 10) / 2;
  cats.forEach((k, i) => {
    const score = card.categories[k];
    const letter = letterFor(score);
    const x = gx + (i % 2) * colW;
    const y = boxTop - 26 - Math.floor(i / 2) * 20;
    w.page.drawText(letter, { x, y, size: 11, font: w.bold, color: TONES[gradeTone(letter)] });
    w.page.drawText(pdfSafe(CATEGORIES[k]), { x: x + 24, y, size: 9, font: w.font, color: INK });
    const s = outOf100(score);
    w.page.drawText(s, { x: x + 24, y: y - 9, size: 7.5, font: w.font, color: MUTED });
  });
  w.y = Math.min(w.y, boxTop - 26 - 2 * 20 - 16);
  w.page.drawRectangle({ x: MARGIN, y: w.y, width: CONTENT_W, height: boxTop - w.y, borderColor: LINE, borderWidth: 0.8 });
  w.y -= 12;
}

function scannedOn(iso: string): string {
  return formatWhen(iso);
}

export async function renderReportPdf(input: PdfReportInput): Promise<Uint8Array> {
  const { scorecard: card, fixList, crawl } = input;
  const doc = await PDFDocument.create();
  const when = new Date(card.fetchedAt);
  const stamp = Number.isNaN(when.getTime()) ? new Date(0) : when;
  doc.setTitle(pdfSafe(`${BRAND.tagline}: ${input.finalUrl}`));
  doc.setAuthor(BRAND.company);
  doc.setSubject("Crawlspace agent-readiness scorecard and fix list");
  doc.setCreator(pdfSafe(BRAND.wordmark));
  doc.setProducer("Crawlspace (pdf-lib)");
  doc.setCreationDate(stamp);
  doc.setModificationDate(stamp);

  const w = new Writer(doc, await doc.embedFont(StandardFonts.Helvetica), await doc.embedFont(StandardFonts.HelveticaBold));

  // Title block: the scanned URL is the title (PdfReport.dc.html); same words as the report page
  w.text(input.finalUrl, { size: 18, bold: true, gap: 4 });
  const siteType = `${SITE_TYPE_WORD[card.siteType] ?? card.siteType} (${SITE_TYPE_SOURCE[card.siteTypeSource] ?? card.siteTypeSource})`;
  w.text(`Scanned ${scannedOn(card.fetchedAt)} · site type ${siteType}`, { size: 9, color: MUTED, gap: 10 });

  const scope = input.crawl.scope;
  const deepPath = scope ? null : enteredDeepPath(input.enteredUrl, input.finalUrl);
  if (scope) w.text(REPORT_TEXT.pathScope(new URL(input.finalUrl).host, scope.rootStatus, scope.path), { size: 9, color: MUTED, gap: 10 });
  if (deepPath) w.text(REPORT_TEXT.deepLink(deepPath, input.finalUrl), { size: 9, color: MUTED, gap: 10 });

  drawScoreBox(w, card);

  w.text("Grades: A 90+, B 80+, C 70+, D 60+, F below 60. Checks that do not apply to this site are left out of the score.", { size: 8, color: MUTED });

  if (input.ownership) drawOwnership(w, input.ownership.record, input.ownership.summary);

  // Fix list
  w.heading(fixList.items.length === 0 ? REPORT_TEXT.noFixesHeading : REPORT_TEXT.fixesHeading);
  if (fixList.items.length === 0) {
    w.text(REPORT_TEXT.noFixesBody);
  } else {
    w.text(`${FIX_SOURCE_TEXT[fixList.source]}.`, { size: 9, color: MUTED, gap: 6 });
    fixList.items.forEach((f, i) => {
      w.ensure(50);
      w.text(`${i + 1}. ${f.title}  [${f.checkId}]`, { size: 11, bold: true, gap: 2 });
      w.text(f.why, { indent: 14, color: INK_2 });
      w.labelled("Fix:", f.how, { indent: 14 });
      if (f.evidenceUrls.length) w.text(`Evidence: ${f.evidenceUrls.join(", ")}`, { indent: 14, size: 8, color: MUTED });
      w.y -= 6;
    });
  }

  if (input.impostor) drawImpostor(w, input.impostor);

  // Every check
  w.heading("Every check");
  for (const c of card.checks) {
    w.ensure(36);
    w.rule();
    const head = `${c.id}  ${c.title}${c.label ? ` (${c.label})` : ""}`;
    const status = STATUS_TEXT[c.status];
    const statusW = w.bold.widthOfTextAtSize(status, 10);
    const lines = wrapText(head, w.bold, 10, CONTENT_W - 110);
    lines.forEach((line, i) => {
      w.ensure(14);
      w.y -= 13.5;
      w.page.drawText(line, { x: MARGIN, y: w.y, size: 10, font: w.bold, color: INK });
      if (i === 0) {
        w.page.drawText(status, { x: PAGE_W - MARGIN - statusW, y: w.y, size: 10, font: w.bold, color: TONES[STATUS_TONE[c.status]] });
        const wt = `weight ${c.weight}`;
        w.page.drawText(wt, { x: PAGE_W - MARGIN - statusW - 12 - w.font.widthOfTextAtSize(wt, 8), y: w.y, size: 8, font: w.font, color: MUTED });
      }
    });
    w.y -= 2;
    for (const e of c.evidence) {
      const where = [e.url, e.technical, e.selector, e.line ? `line ${e.line}` : ""].filter(Boolean).join(" · ");
      w.text(`- ${e.detail}${where ? ` (${where})` : ""}`, { indent: 10, size: 8.5, color: MUTED, gap: 0 });
    }
  }

  // Crawl
  w.heading("How this site was read");
  w.text(
    `${REPORT_TEXT.crawlSummary(crawl.pageRequests, crawl.assetRequests, crawl.blockedBrowserRequests)} Not-applicable checks do not count toward the score.`,
    { size: 9 },
  );
  if (fixList.dropped.total > 0) w.text(REPORT_TEXT.dropped(fixList.dropped.total), { size: 9 });
  for (const s of crawl.skipped) w.text(s.url ? `skipped ${s.url}: ${s.reason}` : s.reason, { size: 8.5, color: MUTED, indent: 10, gap: 0 });
  for (const n of crawl.notes) w.text(n, { size: 8.5, color: MUTED, indent: 10, gap: 0 });
  w.y -= 8;
  w.text(
    "This is an automated check of up to 15 pages at the time shown. Checks marked heuristic or proposed convention are approximations; read the evidence before acting.",
    { size: 8, color: MUTED },
  );

  drawFrame(w, input);
  return doc.save({ useObjectStreams: false });
}

/**
 * The impostor check (PRD-08 requirements 6, 7, 8 and 11): every listed host with full evidence, then every question
 * asked with its answer and each cited URL's class. Classified here from the stored answers, like the report page.
 */
function drawImpostor(w: Writer, record: ImpostorRecord) {
  const panel = loadPanel();
  const f = classifyRecord(record, panel.freeHostingHosts);
  const T = IMPOSTOR_TEXT;
  w.heading(T.heading(f.brand));
  w.text(`${T.brandUsed(f.brand, f.brandSource)} ${T.ownedList(f.ownedDomains)}`, { size: 9, color: MUTED, gap: 6 });
  if (f.status !== "done") {
    w.text(f.status === "unavailable" ? T.notAvailable : T.limited);
    return;
  }
  const perEngine = f.engines.length ? Math.round(f.questions / f.engines.length) : 0;
  w.text([T.asked(f.engines, perEngine, formatWhen(f.ranAt)), f.failed ? T.failed(f.failed) : "", f.reusedFrom ? T.reused[f.reusedFrom] : ""].filter(Boolean).join(" "));
  w.text(impostorOutcome({ answered: f.answered, counts: f.counts, flaggedCount: f.flagged.length }), { bold: true, gap: 6 });
  if (f.flagged.length) {
    w.text(T.pdfFlaggedHeading, { size: 11, bold: true, gap: 4 });
    f.flagged.forEach((h, i) => {
      w.ensure(60);
      w.text(`${i + 1}. ${h.host}: ${T.flaggedLabel(f.brand)}.`, { size: 10, bold: true, gap: 2 });
      w.labelled(`${T.whyFlagged}:`, T.rule[h.rule] ?? h.rule, { indent: 14, size: 9 });
      for (const ev of h.evidence) {
        w.labelled(`${T.assistant}:`, `${ev.engine} · ${T.askedAt} ${formatWhen(ev.askedAt)}`, { indent: 14, size: 9 });
        w.labelled(`${T.question}:`, ev.question, { indent: 14, size: 9 });
        w.labelled(`${T.cited}:`, ev.url, { indent: 14, size: 9 });
        w.labelled(`${T.clip}:`, ev.clip, { indent: 14, size: 8.5, gap: 6 });
      }
    });
  }
  w.text(T.caveat, { size: 9, color: MUTED, gap: 6 });
  if (f.flagged.length) {
    w.text(T.todoHeading, { size: 11, bold: true, gap: 2 });
    T.todo.forEach((t, i) => w.text(`${i + 1}. ${t}`, { size: 9, indent: 10, gap: 1 }));
    w.text(T.todoLimit, { size: 9, color: MUTED, gap: 6 });
  }
  w.text(T.pdfLogHeading, { size: 11, bold: true, gap: 4 });
  const ctx = { ownedDomains: record.ownedDomains, brand: record.brand, freeHostingHosts: panel.freeHostingHosts };
  record.answers.forEach((a, i) => {
    w.ensure(40);
    w.text(`${i + 1}. ${a.engine} · ${formatWhen(a.askedAt)}`, { size: 9, bold: true, gap: 1 });
    w.labelled(`${T.question}:`, a.question, { indent: 14, size: 9 });
    if (a.error) {
      w.text(a.error, { indent: 14, size: 9, color: MUTED });
    } else {
      const cites = a.citations.map((u) => `${u} (${T.verdict[classifyUrl(u, ctx).verdict]})`);
      w.labelled(`${T.sources}:`, cites.length ? cites.join(", ") : T.pdfNoCitations, { indent: 14, size: 8.5 });
      if (a.text) w.labelled(`${T.clip}:`, a.text.length > EVIDENCE_DETAIL_MAX_CHARS ? `${a.text.slice(0, EVIDENCE_DETAIL_MAX_CHARS - 1)}…` : a.text, { indent: 14, size: 8.5 });
    }
    w.y -= 4;
  });
}

/**
 * The ownership questionnaire (PRD-09 section 7): the combined band and both halves, the score by area, then every
 * question with the visitor's answer and, as the next step, the answer one step up the same list. Nothing here is
 * invented: every sentence is the visitor's own answer or an option from the questionnaire.
 */
function drawOwnership(w: Writer, record: OwnershipRecord, s: OwnershipSummary) {
  const T = OWNERSHIP_TEXT;
  const score = scoreOwnership(record.answers);
  w.heading(T.pdfHeading);
  if (s.combined) {
    w.text(T.intro(s.weights.ownership, s.weights.technical), { size: 9, color: MUTED, gap: 6 });
    w.text(`${T.bandLabel}: ${T.band[s.combined.band] ?? s.combined.band}`, { size: 13, bold: true, gap: 2 });
    w.text(T.combinedLine(formatScore(s.combined.score)), { size: 10, gap: 4 });
  } else {
    w.text(T.noTechnical, { size: 9, gap: 4 });
  }
  const weight = (pct: number) => (s.combined ? `, ${T.weightOf(pct)}` : "");
  w.labelled(`${T.ownershipLabel}:`, `${outOf100(s.ownership.score)}, ${T.band[s.ownership.band] ?? s.ownership.band}${weight(s.weights.ownership)}`, { size: 9 });
  w.labelled(`${T.technicalLabel}:`, `${outOf100(s.technical.score)}${weight(s.weights.technical)}`, { size: 9, gap: 4 });
  w.text(`${T.pdfPillars}: ${PILLARS.map((p) => `${PILLAR_NAME[p]} ${formatScore(score.pillars[p].tenths / 10)}`).join(" · ")}`, { size: 9, gap: 6 });
  OWNERSHIP_QUESTIONS.forEach((q, i) => {
    w.ensure(64); // a two-line question plus its two answer lines stay on one page (review NICE 4)
    const chosen = record.answers[q.id] ?? 0;
    w.text(`${i + 1}. ${q.prompt} (${PILLAR_NAME[q.pillar]})`, { size: 9.5, bold: true, gap: 1 });
    w.labelled(T.pdfAnswer, q.options[chosen]?.label ?? "", { indent: 14, size: 9 });
    const next = q.options[chosen + 1];
    w.labelled(T.pdfNext, next ? next.label : T.pdfTop, { indent: 14, size: 9, gap: 4 });
  });
  w.text(T.caveat, { size: 8.5, color: MUTED, gap: 2 });
  w.text(T.scoreUnchanged, { size: 8.5, color: MUTED, gap: 6 });
}

/** `crawlspace-shop.example-2026-11-18.pdf` */
export function pdfFileName(finalUrl: string, fetchedAt: string): string {
  let host = "report";
  try {
    host = new URL(finalUrl).hostname.replace(/[^a-z0-9.-]/gi, "") || host;
  } catch {
    // keep the default
  }
  const day = /^\d{4}-\d{2}-\d{2}/.exec(fetchedAt)?.[0] ?? "undated";
  return `crawlspace-${host}-${day}.pdf`;
}
