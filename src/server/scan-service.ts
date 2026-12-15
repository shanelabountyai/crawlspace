import { assertAllowed, CrawlRefused, normaliseStartUrl, scanUrl, SsrfError, type CrawlOptions } from "@/lib/crawl";
import { generateFixList, type FixListModel } from "@/lib/fixlist";
import { publicReason, SCAN_LIMIT_TEXT } from "@/lib/report/words";
import { modelFromEnv } from "./anthropic-model";
import { enginesFromEnv } from "./answer-engines";
import { ImpostorService, type ImpostorRequest } from "./impostor-service";
import type { OwnershipRecord } from "@/lib/ownership";
import { injectedDeps } from "./crawl-options";
import { getDb } from "./db";
import { hubspotFromEnv } from "./hubspot";
import { ownershipEnabled } from "./ownership";
import { LeadService } from "./lead-service";
import { HOUR_MS, PRODUCTION_IMPOSTOR_LIMITS, PRODUCTION_PDF_LIMITS, PRODUCTION_SCAN_LIMITS, PRUNE_EVERY_MS, QUEUE_LIMIT, REPORT_RETENTION_DAYS, SCAN_DEADLINE_MS, WindowCounter, type PdfLimits, type ScanLimits } from "./limits";
import { clipScorecard, LeadStore, ScanStore, summariseCrawl } from "./store";

export { QUEUE_LIMIT } from "./limits";
export const MAX_URL_LENGTH = 2048;

export type SubmitResult = { ok: true; id: string; url: string; reused?: true } | { ok: false; status: 400 | 429; error: string };

export interface SubmitOptions {
  /** The bucket this submit is counted in: `clientKey(req)` (D-78). Absent → the shared bucket. */
  client?: string;
  /** The signed-in operator's rerun (D-40): always a new scan, not counted against the hourly limits. The queue limit still applies. */
  operator?: boolean;
  /**
   * The visitor ticked "Also check what AI assistants cite for my brand" (PRD-08, D-174 3a). Absent: the scan is
   * exactly as before. A submit with it is never served from the same-URL reuse window (D-184).
   */
  impostor?: ImpostorRequest;
  /**
   * The ownership questionnaire's answers (PRD-09), already validated; only passed when CRAWLSPACE_OWNERSHIP_ENABLED=1.
   * Absent: the scan is exactly as before. Stored with the scan's report only; never changes the score.
   */
  ownership?: OwnershipRecord;
}

export interface ScanServiceDeps {
  crawl?: Pick<CrawlOptions, "guard" | "render" | "renderer">;
  model?: FixListModel | null;
  /** The impostor check (PRD-08). Absent → a check that has no engine, so a ticked box reads "not available". */
  impostor?: ImpostorService;
  queueLimit?: number;
  /** Hourly limits, same-URL reuse and the deadline (PRD-03). Absent → no hourly limit, no reuse, the default deadline. */
  limits?: ScanLimits;
  /** Milliseconds, for the limit windows (tests). */
  now?: () => number;
  /** The scanner (tests inject one that needs no site, or never finishes). */
  scan?: typeof scanUrl;
  /** Where failures are logged with their real cause; the cause never goes into the stored, public error (SEC-9). */
  log?: (message: string, cause?: unknown) => void;
}

/** The bucket of a request whose address is unknown; the same word operator sign-in uses (D-78). */
const SHARED = "shared";
const ALL = "all";

/** A scan recently started for an address. `id` is a promise so submits that arrive while the row is being written wait for the same one. */
type Recent = { at: number; id: Promise<string>; scanId?: string };

/**
 * Web scans. Same path as the CLI: normaliseStartUrl + assertAllowed (SSRF guard) up front, then scanUrl
 * (crawl + engine) and the fix list. One crawl at a time, in process (D-29).
 *
 * Limits (PRD-03, D-127, D-128): after the guard has passed, one synchronous step checks every limit and takes every
 * place it needs (per-client hour, total hour, queue), so submits that arrive together cannot all slip under a limit
 * (the D-92 pattern). Only accepted new scans are counted; a refused submit costs nothing.
 *
 * Same-URL reuse (requirement 3, D-129): a submit for an address that was accepted inside the window gets that scan's
 * id (queued, running or finished) and costs nothing. A scan that failed is forgotten, so a retry crawls again.
 * Kept in memory like the limits: a restart forgets it.
 */
export class ScanService {
  private chain: Promise<void> = Promise.resolve();
  private pending = 0;
  private readonly perClient = new WindowCounter(HOUR_MS);
  private readonly total = new WindowCounter(HOUR_MS);
  private readonly recent = new Map<string, Recent>();
  private lastPrune = Number.NEGATIVE_INFINITY;

  constructor(readonly store: ScanStore, private readonly deps: ScanServiceDeps = {}) {}

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }

  private log(message: string, cause?: unknown): void {
    (this.deps.log ?? ((m, c) => (c === undefined ? console.error(m) : console.error(m, c))))(message, cause);
  }

  async submit(input: unknown, opts: SubmitOptions = {}): Promise<SubmitResult> {
    if (typeof input !== "string" || !input.trim()) return { ok: false, status: 400, error: "enter a website address" };
    if (input.length > MAX_URL_LENGTH) return { ok: false, status: 400, error: "that address is too long" };
    let url: string;
    try {
      url = normaliseStartUrl(input);
      await assertAllowed(url, this.deps.crawl?.guard); // CS-03: refused before any row, queue slot or connection
    } catch (e) {
      if (e instanceof SsrfError) return { ok: false, status: 400, error: `refused: ${publicReason(e.message)}` };
      throw e;
    }
    const limits = opts.operator ? {} : (this.deps.limits ?? {});
    // A ticked check asks again only when there is an engine to ask; with none (production, D-174) the same-address
    // window of D-129 still protects the scanned site (review 2026-12-12, D-190)
    const asksEngine = !!opts.impostor && (this.deps.impostor?.engines.length ?? 0) > 0;
    const reuseMs = asksEngine ? 0 : (limits.reuseWindowMs ?? 0);
    // Ticked scans are remembered apart, so a ticked scan is never handed to a later unticked submit. Answered
    // questionnaires likewise, keyed by the answers, so one visitor's answers are never handed to different ones (PRD-09).
    const reuseKey = `${url}${opts.impostor ? "\n#check" : ""}${opts.ownership ? `\n#own:${JSON.stringify(opts.ownership)}` : ""}`;
    for (;;) {
      const hit = reuseMs > 0 ? this.recent.get(reuseKey) : undefined;
      if (!hit || this.now() - hit.at >= reuseMs) break;
      try {
        const id = await hit.id;
        if (this.recent.get(reuseKey) === hit) return { ok: true, id, url, reused: true };
      } catch {
        // the row it pointed at could not be written; look again
      }
    }
    // From here to the reservations nothing is awaited.
    const now = this.now();
    const client = opts.client ?? SHARED;
    if (limits.perClientPerHour !== undefined && this.perClient.count(client, now) >= limits.perClientPerHour) return { ok: false, status: 429, error: SCAN_LIMIT_TEXT.hourly };
    if (limits.totalPerHour !== undefined && this.total.count(ALL, now) >= limits.totalPerHour) return { ok: false, status: 429, error: SCAN_LIMIT_TEXT.hourly };
    if (this.pending >= (this.deps.queueLimit ?? QUEUE_LIMIT)) return { ok: false, status: 429, error: SCAN_LIMIT_TEXT.busy };
    // Take the slot before the first await, so submits that arrive together cannot all pass the check (review 2026-11-20, CQ-1)
    this.pending++;
    const giveBack = [limits.perClientPerHour !== undefined ? this.perClient.take(client, now) : null, limits.totalPerHour !== undefined ? this.total.take(ALL, now) : null];
    const creating = this.store.create(url);
    const entry: Recent = { at: now, id: creating };
    if (reuseMs > 0) {
      for (const [k, v] of this.recent) if (now - v.at >= reuseMs) this.recent.delete(k);
      this.recent.set(reuseKey, entry);
    }
    let id: string;
    try {
      id = await creating;
    } catch (e) {
      this.pending--;
      for (const give of giveBack) give?.();
      if (this.recent.get(reuseKey) === entry) this.recent.delete(reuseKey);
      throw e;
    }
    entry.scanId = id;
    this.chain = this.chain
      .then(() => this.run(id, url, opts.impostor, client, opts.ownership))
      .catch((e: unknown) => this.log(`crawlspace: scan ${id} ended with an error nothing handled`, e)) // keeps the queue alive
      .finally(() => {
      this.pending--;
    });
    return { ok: true, id, url };
  }

  /** Resolves when every queued scan has finished (tests). */
  idle(): Promise<void> {
    return this.chain;
  }

  /** A failed scan is not handed out again for the same address: the next submit crawls afresh (D-129). */
  private forget(id: string, url: string): void {
    for (const [key, entry] of this.recent) if (entry.scanId === id && (key === url || key.startsWith(`${url}\n#`))) this.recent.delete(key);
  }

  /**
   * Record a failure. An error here is logged, never swallowed (requirement 9); after one more try the row is left as
   * it is, and the scan page stops waiting for it on its own clock (SCAN_STALE_GRACE_MS).
   */
  private async fail(id: string, url: string, why: string): Promise<void> {
    this.forget(id, url);
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        await this.store.markFailed(id, why);
        return;
      } catch (e) {
        this.log(`crawlspace: could not record that scan ${id} failed (attempt ${attempt} of 2)`, e);
      }
    }
  }

  /**
   * One scan, with an overall deadline (requirement 8): when it passes, the scan is failed with a fixed reason and the
   * queue moves on. The crawl itself cannot be cancelled from here; it runs out on its own timeouts (about 6 minutes
   * at worst) and whatever it returns after the deadline is dropped.
   */
  private async run(id: string, url: string, impostorReq?: ImpostorRequest, client = SHARED, ownership?: OwnershipRecord): Promise<void> {
    const deadlineMs = this.deps.limits?.deadlineMs ?? SCAN_DEADLINE_MS;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let late = false;
    const deadline = new Promise<"deadline">((resolve) => {
      timer = setTimeout(() => resolve("deadline"), deadlineMs);
    });
    const work = (async () => {
      await this.store.markRunning(id);
      // Production has no `deps.scan`: the one scanner, scanUrl, as for the CLI (tests/unit/single-path.test.ts)
      const { card, report, snapshot } = this.deps.scan ? await this.deps.scan(url, { ...(this.deps.crawl ?? {}) }) : await scanUrl(url, { ...(this.deps.crawl ?? {}) });
      // Clipped before the fix list is written, so templates and the model prompt are built from bounded evidence
      // (requirement 6); the scores are final by now and are not recomputed.
      const clipped = clipScorecard(card);
      if (late) return "late" as const; // stopped at its deadline: no model call for a result that will be dropped
      const fixList = await generateFixList(clipped, { model: this.deps.model ?? null });
      if (late) return "late" as const;
      // The impostor check never changes the score (D-174 2a) and never fails the scan
      let impostor = null;
      if (impostorReq && snapshot) {
        try {
          impostor = await (this.deps.impostor ?? NO_ENGINES).run(impostorReq, snapshot, client, url);
        } catch (e) {
          this.log(`crawlspace: the impostor check of scan ${id} failed`, e);
        }
      }
      if (late) return "late" as const;
      await this.store.markDone(id, clipped, fixList, summariseCrawl(report), impostor, ownership);
      return "done" as const;
    })();
    try {
      const outcome = await Promise.race([work, deadline]);
      if (outcome === "deadline") {
        late = true;
        work.catch((e: unknown) => this.log(`crawlspace: scan ${id} failed after its deadline`, e));
        this.log(`crawlspace: scan ${id} passed the ${deadlineMs} ms deadline and was stopped`);
        await this.fail(id, url, "failed:timeout");
      }
    } catch (e) {
      if (e instanceof CrawlRefused || e instanceof SsrfError) {
        // The crawler's and the guard's own stated reasons (D-62, D-123): stored and shown as written, except that a
        // raw error message at the end of one is replaced by a fixed cause and logged instead (D-136).
        const reason = publicReason(e.message);
        if (reason !== e.message) this.log(`crawlspace: scan ${id} was stopped`, e);
        await this.fail(id, url, `refused: ${reason}`);
      } else {
        // Anything else is unexpected: a fixed category is stored, the real text goes to the server log only (SEC-9).
        this.log(`crawlspace: scan ${id} failed`, e);
        await this.fail(id, url, "failed:internal");
      }
    } finally {
      clearTimeout(timer);
      await this.prune();
    }
  }

  /**
   * Retention (requirement 7): empty reports older than REPORT_RETENTION_DAYS. Runs at start-up (`getScanService`) and
   * after a scan, at most once every PRUNE_EVERY_MS; no timer is kept. Never throws: a failed prune is logged and tried
   * again next time. The age is measured on the wall clock; `deps.now` only spaces the runs.
   */
  async prune(): Promise<number> {
    const now = this.now();
    if (now - this.lastPrune < PRUNE_EVERY_MS) return 0;
    this.lastPrune = now;
    try {
      const n = await this.store.pruneReports(new Date(Date.now() - REPORT_RETENTION_DAYS * 24 * HOUR_MS));
      if (n > 0) this.log(`crawlspace: emptied ${n} report(s) older than ${REPORT_RETENTION_DAYS} days; the scan rows and leads are kept`);
      return n;
    } catch (e) {
      this.log("crawlspace: could not prune old reports", e);
      return 0;
    }
  }
}

const NO_ENGINES = new ImpostorService([]);

const KEY = Symbol.for("crawlspace.scanService");
type Holder = { [KEY]?: Promise<ScanService> };

/**
 * Production wiring: real SSRF guard, the env-configured model and the production limits, unless the e2e harness
 * injected test deps in process (D-27). No environment variable can change a limit.
 */
export function resolveDeps(): ScanServiceDeps {
  const injected = injectedDeps();
  return {
    crawl: injected?.crawl ? { guard: injected.crawl.guard } : {},
    model: injected && "model" in injected ? (injected.model ?? null) : modelFromEnv(),
    limits: injected?.scanLimits ?? PRODUCTION_SCAN_LIMITS,
    // Engines only with a key (D-174: none on Render); the e2e harness injects recorded ones in process (D-27)
    impostor: new ImpostorService(injected?.impostorEngines ?? enginesFromEnv(), injected?.impostorLimits ?? PRODUCTION_IMPOSTOR_LIMITS, { log: (m, c) => console.error(m, c) }),
  };
}

/** The PDF gate's limits: the production numbers unless the e2e harness injected its own in process (D-27). */
export function resolvePdfLimits(): PdfLimits {
  return injectedDeps()?.pdfLimits ?? PRODUCTION_PDF_LIMITS;
}

export function getScanService(): Promise<ScanService> {
  const g = globalThis as Holder;
  g[KEY] ??= (async () => {
    // The questionnaire's results are shown only with CRAWLSPACE_OWNERSHIP_ENABLED=1 (PRD-09; off by default)
    const store = new ScanStore(getDb(), undefined, { ownership: ownershipEnabled() });
    await store.failInterrupted();
    const svc = new ScanService(store, resolveDeps());
    await svc.prune(); // reports past the retention age (PRD-03 requirement 7); logged, never fatal
    return svc;
  })().catch((e: unknown) => {
    delete g[KEY]; // retry on the next request instead of failing until a restart (review 2026-11-20, CQ-6)
    throw e;
  });
  return g[KEY];
}

const LEADS_KEY = Symbol.for("crawlspace.leadService");
type LeadHolder = { [LEADS_KEY]?: Promise<LeadService> };

/** Production wiring for the PDF gate: same DB as the scans; HubSpot only if the flag is on (D-36). */
export function getLeadService(): Promise<LeadService> {
  const g = globalThis as LeadHolder;
  g[LEADS_KEY] ??= (async () => {
    const svc = await getScanService();
    return new LeadService(svc.store, new LeadStore(getDb()), hubspotFromEnv(), undefined, resolvePdfLimits());
  })().catch((e: unknown) => {
    delete g[LEADS_KEY]; // same as getScanService (CQ-6)
    throw e;
  });
  return g[LEADS_KEY];
}
