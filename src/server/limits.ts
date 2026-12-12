/**
 * Every abuse, capacity and retention number in one place (PRD-03; owner decisions of 2026-11-28 to 2026-11-30,
 * D-127). Change a number here and nowhere else. All counters that use them live in memory on the one app instance
 * (D-29, D-70), so a restart or deploy starts them from zero.
 */
export const HOUR_MS = 3_600_000;

/** Scans waiting or running at once (D-29). */
export const QUEUE_LIMIT = 5;

/** New scans one client address may start per hour (IPv6 by /64, D-78). Unset proxy hops: everyone shares this bucket. */
export const SCANS_PER_CLIENT_PER_HOUR = 5;
/** New scans per hour from all clients together. */
export const SCANS_PER_HOUR_TOTAL = 60;
/** A submit for an address that was queued, running or finished this recently gets the existing scan instead of a new crawl. */
export const SAME_URL_REUSE_MS = 10 * 60_000;
/**
 * A scan still unfinished after this long is failed and the queue moves on. The estimate behind the number was about
 * 6 minutes for the crawler's worst case (MAX_PAGES 15 x (REQUEST_TIMEOUT_MS 10 s + RENDER_TIMEOUT_MS 15 s)). Read
 * more closely (review, D-136) a request may take 20 s (the fetcher's own cap is twice the timeout), pages are a
 * second apart and the model call adds up to 20 s, so a site that answers as slowly as it is allowed could take 9
 * to 10 minutes. Not measured.
 */
export const SCAN_DEADLINE_MS = 10 * 60_000;
/** How long past its deadline a scan may still show as running before the page stops waiting for it. */
export const SCAN_STALE_GRACE_MS = 60_000;

/** PDF-gate submissions accepted per scan per hour (D-38). */
export const PDF_PER_SCAN_PER_HOUR = 10;
/** PDF-gate submissions one client address may make per hour, over all scans. */
export const PDF_PER_CLIENT_PER_HOUR = 5;
/** PDF-gate submissions per hour from all clients together. */
export const PDF_PER_HOUR_TOTAL = 50;

/** Longest `Evidence.detail` kept in a stored report. Scores are computed before the clip and are not affected. */
export const EVIDENCE_DETAIL_MAX_CHARS = 2_000;
/**
 * Most evidence items kept per check in a stored report; the rest are counted in one closing item. Not one of Shane's
 * numbers: chosen by Claude (D-130) because two checks emit one item per finding on a page (every unparseable JSON-LD
 * block, every unlabelled form field), so a clip per item alone does not bound the row.
 */
export const EVIDENCE_ITEMS_MAX_PER_CHECK = 50;
/**
 * Longest fix-list text field kept in a stored report. Derived, not a separate choice: a template fix quotes at
 * most three evidence details after its own sentence, so four times the evidence clip always fits one.
 */
export const FIX_TEXT_MAX_CHARS = 4 * EVIDENCE_DETAIL_MAX_CHARS;

/** After this many days a report's stored scorecard and fix list are emptied; the scan row and its leads stay. */
export const REPORT_RETENTION_DAYS = 90;
/** Expired reports are looked for at start-up and then at most this often, after a scan finishes. */
export const PRUNE_EVERY_MS = 6 * HOUR_MS;

/** What the production scan service is given (`resolveDeps`). A service built without limits applies none of the hourly ones. */
export interface ScanLimits {
  perClientPerHour?: number;
  totalPerHour?: number;
  reuseWindowMs?: number;
  deadlineMs?: number;
}
export const PRODUCTION_SCAN_LIMITS: Readonly<Required<ScanLimits>> = Object.freeze({
  perClientPerHour: SCANS_PER_CLIENT_PER_HOUR,
  totalPerHour: SCANS_PER_HOUR_TOTAL,
  reuseWindowMs: SAME_URL_REUSE_MS,
  deadlineMs: SCAN_DEADLINE_MS,
});

export interface PdfLimits {
  perScanPerHour?: number;
  perClientPerHour?: number;
  totalPerHour?: number;
}
export const PRODUCTION_PDF_LIMITS: Readonly<Required<PdfLimits>> = Object.freeze({
  perScanPerHour: PDF_PER_SCAN_PER_HOUR,
  perClientPerHour: PDF_PER_CLIENT_PER_HOUR,
  totalPerHour: PDF_PER_HOUR_TOTAL,
});

/**
 * Sliding-window counter in memory: how many things each key did in the last `windowMs`. `take` counts one and
 * returns the way to give it back, so a caller can reserve a place before its first `await` and release it if the
 * work is then refused. Only accepted work is ever counted, so the map is bounded by the limits themselves.
 */
export class WindowCounter {
  private readonly hits = new Map<string, number[]>();
  constructor(private readonly windowMs: number = HOUR_MS) {}

  count(key: string, now: number): number {
    const kept = (this.hits.get(key) ?? []).filter((t) => t > now - this.windowMs);
    if (kept.length) this.hits.set(key, kept);
    else this.hits.delete(key);
    return kept.length;
  }

  take(key: string, now: number): () => void {
    for (const k of [...this.hits.keys()]) this.count(k, now); // drop keys whose window has emptied
    const list = this.hits.get(key) ?? [];
    list.push(now);
    this.hits.set(key, list);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const cur = this.hits.get(key);
      const i = cur ? cur.indexOf(now) : -1;
      if (i >= 0) cur!.splice(i, 1);
      if (cur && cur.length === 0) this.hits.delete(key);
    };
  }

  /** Keys currently counted (tests). */
  get size(): number {
    return this.hits.size;
  }
}

/**
 * Impostor check (PRD-08; Shane's answer to its section 7 question 5, D-175). Its own counters, separate from the
 * scan limits and from the PDF gate's, with the PDF gate's numbers (D-127).
 */
/** Questions asked of each answer engine per check (the first this many prompts of rules/impostor-prompts.json). */
export const IMPOSTOR_PROMPTS_PER_ENGINE = 8;
/** Impostor checks one client address may start per hour (cache hits and reruns are not counted). */
export const IMPOSTOR_PER_CLIENT_PER_HOUR = 5;
/** Impostor checks per hour from all clients together. */
export const IMPOSTOR_PER_HOUR_TOTAL = 50;
/** A check for the same brand within this window reuses the stored answers instead of asking the engines again. */
export const IMPOSTOR_CACHE_MS = 24 * HOUR_MS;
/**
 * Chosen by Claude, not Shane (D-181): one engine call may take this long before it counts as not answered, so a
 * check of 8 questions adds at most about 2 minutes (engines are asked side by side, questions one after another).
 */
export const IMPOSTOR_ANSWER_TIMEOUT_MS = 15_000;
/** Longest stored answer text and most stored citations per answer (D-181; the same bounds as fix-list text and evidence items). */
export const IMPOSTOR_ANSWER_MAX_CHARS = FIX_TEXT_MAX_CHARS;
export const IMPOSTOR_CITATIONS_MAX = EVIDENCE_ITEMS_MAX_PER_CHECK;

export interface ImpostorLimits {
  perClientPerHour?: number;
  totalPerHour?: number;
  cacheMs?: number;
}
export const PRODUCTION_IMPOSTOR_LIMITS: Readonly<Required<ImpostorLimits>> = Object.freeze({
  perClientPerHour: IMPOSTOR_PER_CLIENT_PER_HOUR,
  totalPerHour: IMPOSTOR_PER_HOUR_TOTAL,
  cacheMs: IMPOSTOR_CACHE_MS,
});
