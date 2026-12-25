import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { auditFileName, buildAudit, parseAuditRecord, renderAuditPdf, sameTarget, type AuditRecord, type AuditReport } from "@/lib/audit";
import { CATEGORIES, type Category } from "@/lib/checks/types";
import { CrawlRefused, normaliseStartUrl, scanUrl, SsrfError, type CrawlOptions, type UrlScanResult } from "@/lib/crawl";
import { generateFixList, type FixListModel } from "@/lib/fixlist";
import { letterFor } from "@/lib/report/grade";
import { publicReason, SCAN_FAILURE_TEXT } from "@/lib/report/words";
import { toCsv } from "./csv";
import { SCAN_DEADLINE_MS, SCANS_PER_HOUR_TOTAL } from "./limits";
import { clipCrawl, clipFixList, clipScorecard, summariseCrawl } from "./store";

/**
 * The batch audit (D-215, D-216): a list of sites in, one client PDF and one saved scan per site out, plus a summary
 * CSV. An operator's tool for the command line; the web app does not use it. Every scan goes through `scanUrl`, so the
 * SSRF guard, robots.txt, the 15-page budget and one request a second per host hold as they do for a visitor.
 */

/** Most sites one run takes: the app's own hourly total (D-127), so one batch never starts more scans than an hour of the site may. */
export const BATCH_MAX_SITES = SCANS_PER_HOUR_TOTAL;
/** Where output goes unless told otherwise. Gitignored. */
export const AUDITS_DIR = "audits";

export interface BatchOptions {
  outDir: string;
  /** An earlier run's folder: each site found there gets a "What changed" section. */
  previousDir?: string;
  crawl?: Pick<CrawlOptions, "guard" | "render" | "renderer">;
  /** Absent: the standard fixes. The command never passes a model (D-217). */
  model?: FixListModel | null;
  deadlineMs?: number;
  /** The scanner (tests). */
  scan?: typeof scanUrl;
  log?: (line: string) => void;
}

export interface BatchRow {
  url: string;
  status: "done" | "refused" | "failed";
  /** Why there is no report, or why there is no comparison. */
  note: string;
  audit: AuditReport | null;
  report: string;
}

/**
 * One address per line; blank lines and lines starting with # are skipped, and the same address twice is scanned once.
 * Throws on an address that is not a web address, naming the line, before anything is scanned.
 */
export function parseUrlList(text: string): string[] {
  const seen = new Set<string>();
  const bad: string[] = [];
  text.replace(/^\uFEFF/, "").split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith("#")) return;
    try {
      seen.add(normaliseStartUrl(line));
    } catch (e) {
      bad.push(`line ${i + 1}: ${line} (${e instanceof Error ? e.message : String(e)})`);
    }
  });
  if (bad.length) throw new Error(`these lines are not web addresses:\n${bad.join("\n")}`);
  if (seen.size === 0) throw new Error("the list has no addresses");
  if (seen.size > BATCH_MAX_SITES) throw new Error(`the list has ${seen.size} addresses; one run takes at most ${BATCH_MAX_SITES}. Split the file`);
  return [...seen];
}

/**
 * Refuse a site list or scan output where git would pick it up: inside the repository only `audits/` is ignored, and
 * the repository is public (D-216).
 */
export function assertNotCommittable(path: string, repo: string): void {
  const rel = relative(resolve(repo), resolve(path));
  const outside = rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel);
  if (!outside && rel !== AUDITS_DIR && !rel.startsWith(AUDITS_DIR + sep)) throw new Error(`${path} is inside the repository, which is public. Keep site lists and scan output under ${AUDITS_DIR}/ or outside it`);
}

export function toRecord(enteredUrl: string, r: UrlScanResult, fixList: AuditRecord["fixList"]): AuditRecord {
  return {
    version: 1,
    enteredUrl,
    scorecard: clipScorecard(r.card),
    fixList: clipFixList(fixList),
    crawl: clipCrawl(summariseCrawl(r.report)),
    pages: r.snapshot.pages.map((p) => ({ url: p.url, kind: p.kind, status: p.status })),
  };
}

/** Every readable saved scan directly under a run's folder. A broken one is reported and left out. */
export function loadRun(dir: string, log: (line: string) => void = () => {}): AuditRecord[] {
  if (!existsSync(dir)) throw new Error(`no such folder: ${dir}`);
  const out: AuditRecord[] = [];
  for (const d of readdirSync(dir, { withFileTypes: true })) {
    const file = join(dir, d.name, "scan.json");
    if (!d.isDirectory() || !existsSync(file)) continue;
    try {
      out.push(parseAuditRecord(readFileSync(file, "utf8")));
    } catch (e) {
      log(`${file} left out: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return out;
}

const DEADLINE = Symbol("deadline");

async function withDeadline<T>(work: Promise<T>, ms: number): Promise<T | typeof DEADLINE> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  work.catch(() => undefined); // a scan that fails after its deadline must not end the batch
  try {
    return await Promise.race([work, new Promise<typeof DEADLINE>((ok) => { timer = setTimeout(() => ok(DEADLINE), ms); })]);
  } finally {
    clearTimeout(timer);
  }
}

const CATS = Object.keys(CATEGORIES) as Category[];
export const SUMMARY_HEADER = [
  "url", "status", "note", "final_url", "scanned_at", "site_type", "overall_out_of_100", ...CATS.map((c) => `${c}_grade`),
  "failed", "partial", "passed", "not_applicable", "quick_wins", "larger_work", "top_finding",
  "previous_scan_at", "previous_overall", "score_change", "fixed", "new_findings", "report",
] as const;

export function summaryCsv(rows: readonly BatchRow[]): string {
  return toCsv(
    SUMMARY_HEADER,
    rows.map((r) => {
      const a = r.audit;
      if (!a) return SUMMARY_HEADER.map((h) => (h === "url" ? r.url : h === "status" ? r.status : h === "note" ? r.note : ""));
      const card = a.record.scorecard;
      return [
        r.url, r.status, r.note, card.url, card.fetchedAt, card.siteType, card.overall, ...CATS.map((c) => letterFor(card.categories[c])),
        a.counts.fail, a.counts.partial, a.counts.pass, a.counts.notApplicable, a.plan.quick.length, a.plan.larger.length, a.findings[0]?.fix.title ?? "",
        a.diff?.beforeAt, a.diff?.overall.before, a.diff?.overall.change, a.diff?.fixed.length, a.diff?.added.length, r.report,
      ];
    }),
  );
}

/** Folder per site, by the host as entered; a second address on one host gets "-2". */
function folderFor(url: string, used: Set<string>): string {
  const host = new URL(url).hostname.replace(/[^a-z0-9.-]/gi, "") || "site";
  let name = host;
  for (let n = 2; used.has(name); n++) name = `${host}-${n}`;
  used.add(name);
  return name;
}

/**
 * Scan the addresses one after another (D-29) and write the results. One site's failure never stops the rest. The
 * summary is rewritten after every site, so a run that is interrupted keeps what it had.
 */
export async function runBatch(urls: readonly string[], opts: BatchOptions): Promise<BatchRow[]> {
  const log = opts.log ?? (() => {});
  const summary = join(opts.outDir, "summary.csv");
  if (existsSync(summary)) throw new Error(`${opts.outDir} already holds a run; choose another folder`);
  const earlier = opts.previousDir ? loadRun(opts.previousDir, log) : [];
  mkdirSync(opts.outDir, { recursive: true });
  const rows: BatchRow[] = [];
  const used = new Set<string>();
  const deadlineMs = opts.deadlineMs ?? SCAN_DEADLINE_MS;

  for (const [i, url] of urls.entries()) {
    log(`[${i + 1}/${urls.length}] ${url}`);
    let row: BatchRow = { url, status: "failed", note: SCAN_FAILURE_TEXT.internal, audit: null, report: "" };
    try {
      const result = await withDeadline((opts.scan ?? scanUrl)(url, { ...(opts.crawl ?? {}) }), deadlineMs);
      if (result === DEADLINE) row = { ...row, note: SCAN_FAILURE_TEXT.timeout };
      else row = await writeSite(url, result, folderFor(url, used), earlier, opts);
    } catch (e) {
      if (e instanceof CrawlRefused || e instanceof SsrfError) row = { ...row, status: "refused", note: publicReason(e.message) };
      else log(`  ${e instanceof Error ? (e.stack ?? e.message) : String(e)}`); // the real cause is for the operator's screen, not the CSV
    }
    rows.push(row);
    writeFileSync(summary, summaryCsv(rows));
    log(row.audit ? `  ${row.audit.record.scorecard.overall ?? "n/a"} / 100, ${row.audit.findings.length} findings${row.note ? `; ${row.note}` : ""}` : `  no report: ${row.note}`);
  }
  return rows;
}

async function writeSite(url: string, result: UrlScanResult, folder: string, earlier: readonly AuditRecord[], opts: BatchOptions): Promise<BatchRow> {
  // Clipped first, so the fixes quote bounded evidence, as in the scan service (PRD-03 requirement 6)
  const fixList = await generateFixList(clipScorecard(result.card), { model: opts.model ?? null });
  const record = toRecord(url, result, fixList);
  // The newest earlier scan of this site, should the folder hold more than one
  const previous = earlier.filter((r) => sameTarget(r, record)).sort((a, b) => Date.parse(b.scorecard.fetchedAt) - Date.parse(a.scorecard.fetchedAt))[0] ?? null;
  const audit = buildAudit(record, previous);
  const dir = join(opts.outDir, folder);
  mkdirSync(dir, { recursive: true });
  const file = auditFileName(record.scorecard.url, record.scorecard.fetchedAt);
  writeFileSync(join(dir, "scan.json"), JSON.stringify(record, null, 2) + "\n");
  writeFileSync(join(dir, file), await renderAuditPdf(audit));
  return { url, status: "done", note: opts.previousDir && !previous ? "no earlier scan of this site to compare with" : "", audit, report: `${folder}/${file}` };
}
