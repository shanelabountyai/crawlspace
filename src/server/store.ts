import { randomBytes } from "node:crypto";
import type { CrawlReport } from "@/lib/crawl";
import type { FixList } from "@/lib/fixlist";
import { classifyRecord, IMPOSTOR_STATUSES, type FlaggedHost, type ImpostorFindings, type ImpostorRecord } from "@/lib/impostor";
import { readOwnershipRecord, summariseOwnership, type OwnershipRecord, type OwnershipSummary } from "@/lib/ownership";
import { publicReason, publicScanError } from "@/lib/report/words";
import type { Scorecard } from "@/lib/scan";
import type { Db } from "./db";
import { EVIDENCE_DETAIL_MAX_CHARS, EVIDENCE_ITEMS_MAX_PER_CHECK, FIX_TEXT_MAX_CHARS, IMPOSTOR_ANSWER_MAX_CHARS, IMPOSTOR_CITATIONS_MAX } from "./limits";

export const SCAN_STATUSES = ["queued", "running", "done", "failed"] as const;
export type ScanStatus = (typeof SCAN_STATUSES)[number];

/** Crawl facts worth keeping (D-29: no page HTML). */
export interface CrawlSummary {
  pageRequests: number;
  assetRequests: number;
  blockedBrowserRequests: number;
  skipped: { url: string; reason: string }[];
  notes: string[];
  /** False when a page could not be rendered (PRD-02 requirement 6). Absent on reports stored before the flag existed. */
  rendered?: boolean;
  /** Path-scoped scans only (PRD-07): the path scored as the home page and what the root answered. */
  scope?: { path: string; rootStatus: number };
}

export interface ReportView {
  finalUrl: string;
  siteType: string;
  rubricVersion: number;
  overall: number | null;
  scorecard: Scorecard;
  fixList: FixList;
  crawl: CrawlSummary;
  /**
   * The impostor check (PRD-08), classified on read. Absent: not run (the box was not ticked, or the report was stored
   * before the check existed). Only the count and the first flagged host are here; every flagged host and the full
   * question-by-question log go only into the PDF, behind the gate (requirement 11, D-183). The public name is
   * `citedSites`: this view is served as JSON, and a key called "impostor" over a named host would read as a verdict
   * (requirement 6; review 2026-12-12, D-194).
   */
  citedSites?: ImpostorSummary;
  /**
   * The ownership questionnaire's result (PRD-09): bands and scores only, computed on read from the stored answers and
   * the stored /100 score. Absent unless the questionnaire was answered and CRAWLSPACE_OWNERSHIP_ENABLED=1. The
   * per-question answers are only in the PDF, behind the gate (PRD-09 section 7).
   */
  ownership?: OwnershipSummary;
}

/** The public part of the impostor findings (requirement 11). */
export type ImpostorSummary = Omit<ImpostorFindings, "flagged"> & { flaggedCount: number; first: FlaggedHost | null };

export function summariseImpostor(f: ImpostorFindings): ImpostorSummary {
  const { flagged, ...rest } = f;
  const first = flagged[0];
  return { ...rest, flaggedCount: flagged.length, first: first ? { ...first, evidence: first.evidence.slice(0, 1) } : null };
}

/** A stored impostor record, or null when the field is absent or unreadable (read as "not run"). */
export function readImpostor(value: unknown): ImpostorRecord | null {
  const r = value as Partial<ImpostorRecord> | null | undefined;
  if (!r || typeof r !== "object" || r.version !== 1 || !IMPOSTOR_STATUSES.includes(r.status as never)) return null;
  if (typeof r.brand !== "string" || !Array.isArray(r.ownedDomains) || !Array.isArray(r.answers)) return null;
  return r as ImpostorRecord;
}

/** Bound what the check can put in the database (as PRD-03 requirement 6): answer text, citations, every free text. */
export function clipImpostor(r: ImpostorRecord): ImpostorRecord {
  const max = EVIDENCE_DETAIL_MAX_CHARS;
  return {
    ...r,
    brand: clipText(r.brand, 200),
    ownedDomains: r.ownedDomains.slice(0, 6).map((d) => clipText(d, 253)),
    answers: r.answers.slice(0, 200).map((a) => ({
      ...a,
      question: clipText(a.question, max),
      text: clipText(a.text, IMPOSTOR_ANSWER_MAX_CHARS),
      citations: a.citations.slice(0, IMPOSTOR_CITATIONS_MAX).map((c) => clipText(c, max)),
    })),
  };
}

export interface ScanView {
  id: string;
  url: string;
  status: ScanStatus;
  error: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  report: ReportView | null;
  /** True when this scan finished with a report that has since been emptied (older than REPORT_RETENTION_DAYS). */
  expired: boolean;
}

export function summariseCrawl(report: CrawlReport): CrawlSummary {
  return {
    pageRequests: report.requests.filter((r) => r.kind === "page").length,
    assetRequests: report.requests.filter((r) => r.kind === "asset").length,
    blockedBrowserRequests: report.renderEvents.filter((e) => e.action === "blocked").length,
    skipped: report.skipped.map((s) => ({ ...s })),
    notes: [...report.notes],
    rendered: report.rendered,
    ...(report.scope ? { scope: { ...report.scope } } : {}),
  };
}

/** At most `max` characters; a cut text ends in "…" so a reader can tell. Never cuts a surrogate pair in half. */
export function clipText(text: string, max: number): string {
  if (text.length <= max) return text;
  let end = max - 1;
  const last = text.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) end--;
  return `${text.slice(0, end)}…`;
}

const MORE_EVIDENCE = /^\d+ more items like these were found and not kept$/;
const MORE_SKIPPED = /^\d+ more were skipped and not kept$/;
const MORE_NOTES = /^\d+ more notes were not kept$/;

/** The first `max` items plus one closing item that counts the rest. A list already closed that way is left as it is, so clipping twice equals clipping once. */
function capList<T>(items: T[], max: number, isClosing: (item: T) => boolean, closing: (more: number) => T): T[] {
  if (items.length <= max) return items;
  if (items.length === max + 1 && isClosing(items[max]!)) return items;
  return [...items.slice(0, max), closing(items.length - max)];
}

/**
 * Bound what one scan can put in the database (PRD-03 requirement 6; review 2026-11-20, CQ-5): a site decides how
 * long its headings, field names, URLs and error texts are and how many findings a page has, and all of them are
 * quoted in evidence. Works on copies, after the engine has scored: status, weight, score and category totals are
 * passed through untouched (CS-01, CS-05).
 */
export function clipScorecard(card: Scorecard): Scorecard {
  const max = EVIDENCE_DETAIL_MAX_CHARS;
  return {
    ...card,
    checks: card.checks.map((c) => ({
      ...c,
      evidence: capList(
        c.evidence,
        EVIDENCE_ITEMS_MAX_PER_CHECK,
        (e) => e.url === undefined && MORE_EVIDENCE.test(e.detail),
        (more) => ({ detail: `${more} more items like these were found and not kept` }),
      ).map((e) => ({
        ...e,
        detail: clipText(e.detail, max),
        ...(e.url === undefined ? {} : { url: clipText(e.url, max) }),
        ...(e.selector === undefined ? {} : { selector: clipText(e.selector, max) }),
        ...(e.technical === undefined ? {} : { technical: clipText(e.technical, max) }),
      })),
    })),
  };
}

export function clipFixList(fixList: FixList): FixList {
  return {
    ...fixList,
    items: fixList.items.map((f) => ({
      ...f,
      title: clipText(f.title, FIX_TEXT_MAX_CHARS),
      why: clipText(f.why, FIX_TEXT_MAX_CHARS),
      how: clipText(f.how, FIX_TEXT_MAX_CHARS),
      evidenceUrls: f.evidenceUrls.slice(0, EVIDENCE_ITEMS_MAX_PER_CHECK).map((u) => clipText(u, EVIDENCE_DETAIL_MAX_CHARS)),
    })),
    dropped: { ...fixList.dropped, items: fixList.dropped.items.slice(0, EVIDENCE_ITEMS_MAX_PER_CHECK).map((d) => ({ ...d, detail: clipText(d.detail, EVIDENCE_DETAIL_MAX_CHARS) })) },
    ...(fixList.note === undefined ? {} : { note: clipText(fixList.note, EVIDENCE_DETAIL_MAX_CHARS) }),
  };
}

/** Also where a note's raw error tail becomes a fixed cause (`publicReason`), so it is neither stored nor served. */
export function clipCrawl(crawl: CrawlSummary): CrawlSummary {
  const max = EVIDENCE_DETAIL_MAX_CHARS;
  return {
    ...crawl,
    skipped: capList(
      crawl.skipped,
      EVIDENCE_ITEMS_MAX_PER_CHECK,
      (s) => s.url === "" && MORE_SKIPPED.test(s.reason),
      (more) => ({ url: "", reason: `${more} more were skipped and not kept` }),
    ).map((s) => ({ url: clipText(s.url, max), reason: clipText(publicReason(s.reason), max) })),
    notes: capList(crawl.notes, EVIDENCE_ITEMS_MAX_PER_CHECK, (n) => MORE_NOTES.test(n), (more) => `${more} more notes were not kept`).map((n) => clipText(publicReason(n), max)),
  };
}

/**
 * URL-safe, unguessable scan id (reports are private by link). Never starts with "-", so the CSV formula guard
 * leaves it alone and exported ids match stored ones exactly (D-46). Existing ids still match `SCAN_ID_RE`.
 */
export function newScanId(): string {
  for (;;) {
    const id = randomBytes(12).toString("base64url");
    if (id[0] !== "-") return id;
  }
}

export const SCAN_ID_RE = /^[A-Za-z0-9_-]{16}$/;

export class ScanStore {
  constructor(
    private readonly db: Db,
    private readonly now: () => Date = () => new Date(),
    /** `ownership`: show stored questionnaire answers (PRD-09). Off by default; production passes `ownershipEnabled()`. */
    private readonly opts: { ownership?: boolean } = {},
  ) {}

  async create(url: string): Promise<string> {
    const id = newScanId();
    await this.db.scan.create({ data: { id, url, status: "queued", createdAt: this.now() } });
    return id;
  }

  /** Only a queued scan starts: one that was failed at its deadline, or finished, is not turned back (PRD-03 requirement 8). */
  async markRunning(id: string): Promise<void> {
    await this.db.scan.updateMany({ where: { id, status: "queued" }, data: { status: "running", startedAt: this.now() } });
  }

  /** Everything is clipped here, whoever calls (PRD-03 requirement 6); the score columns are copied from the scorecard as computed. */
  /**
   * The impostor record, when there is one, is stored inside the crawl column's JSON under `impostor` (D-182): no
   * migration, and retention empties it with the rest of the report.
   */
  /** Questionnaire answers (PRD-09), when given, go in the same JSON under `ownership`: the version and the answers only. */
  async markDone(id: string, card: Scorecard, fixList: FixList, crawl: CrawlSummary, impostor?: ImpostorRecord | null, ownership?: OwnershipRecord | null): Promise<void> {
    const report = {
      finalUrl: card.url,
      siteType: card.siteType,
      rubricVersion: card.rubricVersion,
      overall: card.overall,
      scorecard: JSON.stringify(clipScorecard(card)),
      fixList: JSON.stringify(clipFixList(fixList)),
      crawl: JSON.stringify({
        ...clipCrawl(crawl),
        ...(impostor ? { impostor: clipImpostor(impostor) } : {}),
        ...(ownership ? { ownership: { version: ownership.version, answers: { ...ownership.answers } } } : {}),
      }),
    };
    await this.db.$transaction([
      this.db.report.upsert({ where: { scanId: id }, create: { scanId: id, ...report }, update: report }),
      this.db.scan.update({ where: { id }, data: { status: "done", error: null, finishedAt: this.now() } }),
    ]);
  }

  /**
   * `error` is "refused: <the crawler's or the guard's stated reason>" or "failed:<code>" (`SCAN_FAILURE_TEXT`); what
   * is served in public goes through `publicScanError` on the way out. A finished scan is left alone.
   */
  async markFailed(id: string, error: string): Promise<void> {
    await this.db.scan.updateMany({ where: { id, status: { in: ["queued", "running"] } }, data: { status: "failed", error: error.slice(0, 2000), finishedAt: this.now() } });
  }

  /** On startup: scans left queued or running by a previous process will never finish (D-29). */
  async failInterrupted(): Promise<number> {
    const r = await this.db.scan.updateMany({
      where: { status: { in: ["queued", "running"] } },
      data: { status: "failed", error: "interrupted: the server restarted before this scan finished; run it again", finishedAt: this.now() },
    });
    return r.count;
  }

  /**
   * Retention (PRD-03 requirement 7, D-131): empty the scorecard, fix list and crawl summary of every report whose scan
   * was created before `olderThan`. The scan row (site, status, dates), the report's score columns and all leads stay,
   * so operator history is kept (D-40). An emptied report reads as `expired`. Needs no schema change: the three
   * columns hold "" instead of JSON. Safe to run again, and on rows written by any earlier version. Returns how many
   * reports were emptied. SQLite reuses the freed pages; the file itself does not shrink.
   */
  async pruneReports(olderThan: Date): Promise<number> {
    let pruned = 0;
    for (;;) {
      const batch = await this.db.report.findMany({ where: { scorecard: { not: "" }, scan: { createdAt: { lt: olderThan } } }, select: { scanId: true }, take: 200 });
      if (batch.length === 0) return pruned;
      const r = await this.db.report.updateMany({ where: { scanId: { in: batch.map((b) => b.scanId) } }, data: { scorecard: "", fixList: "", crawl: "" } });
      pruned += r.count;
      if (r.count === 0) return pruned; // nothing changed: do not loop on rows that cannot be updated
    }
  }

  /** The stored questionnaire answers (PDF, HubSpot mapping and operator rerun only); null when the flag is off (PRD-09). */
  async ownershipRecord(id: string): Promise<OwnershipRecord | null> {
    if (!this.opts.ownership || !SCAN_ID_RE.test(id)) return null;
    const r = await this.db.report.findUnique({ where: { scanId: id }, select: { crawl: true } });
    if (!r || !r.crawl) return null;
    try {
      return readOwnershipRecord((JSON.parse(r.crawl) as { ownership?: unknown }).ownership);
    } catch {
      return null;
    }
  }

  /** The full stored impostor record (PDF and operator rerun only; the public view has the summary). */
  impostorRecord(id: string): Promise<ImpostorRecord | null> {
    return impostorRecordOf(this.db, id);
  }

  async get(id: string): Promise<ScanView | null> {
    if (!SCAN_ID_RE.test(id)) return null;
    const s = await this.db.scan.findUnique({ where: { id }, include: { report: true } });
    if (!s) return null;
    const expired = !!s.report && s.report.scorecard === "";
    const stored = s.report && !expired ? (JSON.parse(s.report.crawl) as CrawlSummary & { impostor?: unknown; ownership?: unknown }) : null;
    // `ownership` is always taken out of the crawl summary, so stored answers never reach the public JSON (PRD-09)
    const { impostor: rawImpostor, ownership: rawOwnership, ...crawl } = stored ?? { impostor: undefined, ownership: undefined };
    const record = readImpostor(rawImpostor);
    const ownership = this.opts.ownership && s.report ? readOwnershipRecord(rawOwnership) : null;
    const iso = (d: Date | null) => (d ? d.toISOString() : null);
    return {
      id: s.id,
      url: s.url,
      status: s.status as ScanStatus,
      error: publicScanError(s.error), // never raw exception text (review 2026-11-20, SEC-9)
      createdAt: s.createdAt.toISOString(),
      startedAt: iso(s.startedAt),
      finishedAt: iso(s.finishedAt),
      expired,
      report: s.report && !expired
        ? {
            finalUrl: s.report.finalUrl,
            siteType: s.report.siteType,
            rubricVersion: s.report.rubricVersion,
            overall: s.report.overall,
            scorecard: JSON.parse(s.report.scorecard) as Scorecard,
            fixList: JSON.parse(s.report.fixList) as FixList,
            crawl: clipCrawl(crawl as CrawlSummary), // rows stored before PRD-03 may hold raw error tails
            ...(record ? { citedSites: summariseImpostor(classifyRecord(record)) } : {}),
            ...(ownership ? { ownership: summariseOwnership(ownership, s.report.overall) } : {}),
          }
        : null,
    };
  }
}

/** The stored impostor record of a finished scan (the PDF and the operator's rerun), or null. */
export async function impostorRecordOf(db: Db, id: string): Promise<ImpostorRecord | null> {
  if (!SCAN_ID_RE.test(id)) return null;
  const r = await db.report.findUnique({ where: { scanId: id }, select: { crawl: true } });
  if (!r || !r.crawl) return null;
  try {
    return readImpostor((JSON.parse(r.crawl) as { impostor?: unknown }).impostor);
  } catch {
    return null;
  }
}

/** off: HubSpot not enabled. no-consent: enabled, but the visitor did not tick the box, so nothing was sent (PRD-03). */
export const HUBSPOT_STATUSES = ["off", "sent", "failed", "no-consent"] as const;
export type HubSpotStatus = (typeof HUBSPOT_STATUSES)[number];

export interface LeadView {
  id: string;
  scanId: string;
  scanUrl: string;
  email: string;
  createdAt: string;
  hubspotStatus: HubSpotStatus;
  hubspotError: string | null;
}

/** A scan row for the operator page (no scorecard JSON parsed). */
export interface ScanListItem {
  id: string;
  url: string;
  status: ScanStatus;
  createdAt: string;
  finishedAt: string | null;
  overall: number | null;
  categories: Record<string, number | null> | null;
  leadCount: number;
  /** The report's blobs were emptied by retention; the score is still known. */
  expired: boolean;
  /** The public error of a failed scan (never raw exception text), for the operator's status column. */
  error: string | null;
  /** AI suggestions the validator dropped for this report (CS-04, D-28); 0 when none or unknown. */
  dropped: number;
}

/** One writer at a time per database for the gate's count-then-insert (the app is one process, D-29). */
const gateQueues = new WeakMap<Db, Promise<unknown>>();

/** Leads left at the PDF gate (D-36). */
export class LeadStore {
  constructor(private readonly db: Db, private readonly now: () => Date = () => new Date()) {}

  /**
   * The gate's write (PRD-03 requirement 4; NEXT item 4): count this scan's and everyone's leads since `since` and
   * insert the new one in one transaction, one request at a time, so posts that arrive together can never store more
   * than a limit allows. Returns the lead, or which limit refused it.
   */
  createWithinLimits(scanId: string, email: string, limits: { since: Date; perScan?: number; total?: number }): Promise<LeadView | "scan-limit" | "total-limit"> {
    const turn = (gateQueues.get(this.db) ?? Promise.resolve()).then(
      () =>
        this.db.$transaction(async (tx) => {
          if (limits.perScan !== undefined && (await tx.lead.count({ where: { scanId, createdAt: { gte: limits.since } } })) >= limits.perScan) return "scan-limit" as const;
          if (limits.total !== undefined && (await tx.lead.count({ where: { createdAt: { gte: limits.since } } })) >= limits.total) return "total-limit" as const;
          const row = await tx.lead.create({
            data: { id: newScanId(), scanId, email, createdAt: this.now(), hubspotStatus: "off" },
            include: { scan: { select: { url: true } } },
          });
          return toLead(row);
        }),
    );
    gateQueues.set(this.db, turn.catch(() => undefined));
    return turn;
  }

  async create(scanId: string, email: string): Promise<LeadView> {
    const row = await this.db.lead.create({
      data: { id: newScanId(), scanId, email, createdAt: this.now(), hubspotStatus: "off" },
      include: { scan: { select: { url: true } } },
    });
    return toLead(row);
  }

  async setHubSpot(id: string, status: HubSpotStatus, error: string | null = null): Promise<void> {
    await this.db.lead.update({ where: { id }, data: { hubspotStatus: status, hubspotError: error?.slice(0, 500) ?? null } });
  }

  async countSince(scanId: string, since: Date): Promise<number> {
    return this.db.lead.count({ where: { scanId, createdAt: { gte: since } } });
  }

  async list(limit = 500): Promise<LeadView[]> {
    const rows = await this.db.lead.findMany({ orderBy: { createdAt: "desc" }, take: limit, include: { scan: { select: { url: true } } } });
    return rows.map(toLead);
  }
}

function toLead(r: { id: string; scanId: string; email: string; createdAt: Date; hubspotStatus: string; hubspotError: string | null; scan: { url: string } }): LeadView {
  return { id: r.id, scanId: r.scanId, scanUrl: r.scan.url, email: r.email, createdAt: r.createdAt.toISOString(), hubspotStatus: r.hubspotStatus as HubSpotStatus, hubspotError: r.hubspotError };
}

/** Newest scans first with their score and lead count, for the operator page (D-40). */
export async function listScans(db: Db, limit = 200): Promise<ScanListItem[]> {
  const rows = await db.scan.findMany({
    orderBy: { createdAt: "desc" },
    take: limit,
    include: { report: { select: { overall: true, scorecard: true, fixList: true } }, _count: { select: { leads: true } } },
  });
  return rows.map((s) => {
    let categories: Record<string, number | null> | null = null;
    const expired = !!s.report && s.report.scorecard === "";
    let dropped = 0;
    if (s.report && !expired) {
      try {
        const total = (JSON.parse(s.report.fixList) as Partial<FixList>).dropped?.total;
        if (typeof total === "number" && Number.isFinite(total)) dropped = total;
      } catch {
        dropped = 0;
      }
      try {
        categories = (JSON.parse(s.report.scorecard) as Scorecard).categories;
      } catch {
        categories = null;
      }
    }
    return {
      id: s.id,
      url: s.url,
      status: s.status as ScanStatus,
      createdAt: s.createdAt.toISOString(),
      finishedAt: s.finishedAt ? s.finishedAt.toISOString() : null,
      overall: s.report?.overall ?? null,
      categories,
      leadCount: s._count.leads,
      expired,
      error: publicScanError(s.error),
      dropped,
    };
  });
}
