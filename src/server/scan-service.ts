import { assertAllowed, CrawlRefused, normaliseStartUrl, scanUrl, SsrfError, type CrawlOptions } from "@/lib/crawl";
import { generateFixList, type FixListModel } from "@/lib/fixlist";
import { SCAN_LIMIT_TEXT } from "@/lib/report/words";
import { modelFromEnv } from "./anthropic-model";
import { injectedDeps } from "./crawl-options";
import { getDb } from "./db";
import { hubspotFromEnv } from "./hubspot";
import { LeadService } from "./lead-service";
import { HOUR_MS, PRODUCTION_SCAN_LIMITS, QUEUE_LIMIT, WindowCounter, type ScanLimits } from "./limits";
import { LeadStore, ScanStore, summariseCrawl } from "./store";

export { QUEUE_LIMIT } from "./limits";
export const MAX_URL_LENGTH = 2048;

export type SubmitResult = { ok: true; id: string; url: string; reused?: true } | { ok: false; status: 400 | 429; error: string };

export interface SubmitOptions {
  /** The bucket this submit is counted in: `clientKey(req)` (D-78). Absent → the shared bucket. */
  client?: string;
  /** The signed-in operator's rerun (D-40): always a new scan, not counted against the hourly limits. The queue limit still applies. */
  operator?: boolean;
}

export interface ScanServiceDeps {
  crawl?: Pick<CrawlOptions, "guard" | "render" | "renderer">;
  model?: FixListModel | null;
  queueLimit?: number;
  /** Hourly limits and same-URL reuse (PRD-03). Absent → none: production always passes them (`resolveDeps`). */
  limits?: ScanLimits;
  /** Milliseconds, for the limit windows (tests). */
  now?: () => number;
  /** The scanner (tests inject one that needs no site, or never finishes). */
  scan?: typeof scanUrl;
}

/** The bucket of a request whose address is unknown; the same word operator sign-in uses (D-78). */
const SHARED = "shared";
const ALL = "all";

/** A scan recently started for an address. `id` is a promise so submits that arrive while the row is being written wait for the same one. */
type Recent = { at: number; id: Promise<string>; scanId?: string };

function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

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

  constructor(readonly store: ScanStore, private readonly deps: ScanServiceDeps = {}) {}

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }

  async submit(input: unknown, opts: SubmitOptions = {}): Promise<SubmitResult> {
    if (typeof input !== "string" || !input.trim()) return { ok: false, status: 400, error: "enter a website address" };
    if (input.length > MAX_URL_LENGTH) return { ok: false, status: 400, error: "that address is too long" };
    let url: string;
    try {
      url = normaliseStartUrl(input);
      await assertAllowed(url, this.deps.crawl?.guard); // CS-03: refused before any row, queue slot or connection
    } catch (e) {
      if (e instanceof SsrfError) return { ok: false, status: 400, error: `refused: ${e.message}` };
      throw e;
    }
    const limits = opts.operator ? {} : (this.deps.limits ?? {});
    const reuseMs = limits.reuseWindowMs ?? 0;
    for (;;) {
      const hit = reuseMs > 0 ? this.recent.get(url) : undefined;
      if (!hit || this.now() - hit.at >= reuseMs) break;
      try {
        const id = await hit.id;
        if (this.recent.get(url) === hit) return { ok: true, id, url, reused: true };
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
      this.recent.set(url, entry);
    }
    let id: string;
    try {
      id = await creating;
    } catch (e) {
      this.pending--;
      for (const give of giveBack) give?.();
      if (this.recent.get(url) === entry) this.recent.delete(url);
      throw e;
    }
    entry.scanId = id;
    this.chain = this.chain.then(() => this.run(id, url)).finally(() => {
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
    if (this.recent.get(url)?.scanId === id) this.recent.delete(url);
  }

  private async run(id: string, url: string): Promise<void> {
    try {
      await this.store.markRunning(id);
      const { card, report } = await (this.deps.scan ?? scanUrl)(url, { ...(this.deps.crawl ?? {}) });
      const fixList = await generateFixList(card, { model: this.deps.model ?? null });
      await this.store.markDone(id, card, fixList, summariseCrawl(report));
    } catch (e) {
      const why = e instanceof CrawlRefused || e instanceof SsrfError ? `refused: ${message(e)}` : `scan failed: ${message(e)}`;
      this.forget(id, url);
      await this.store.markFailed(id, why).catch(() => undefined);
    }
  }
}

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
  };
}

export function getScanService(): Promise<ScanService> {
  const g = globalThis as Holder;
  g[KEY] ??= (async () => {
    const store = new ScanStore(getDb());
    await store.failInterrupted();
    return new ScanService(store, resolveDeps());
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
    return new LeadService(svc.store, new LeadStore(getDb()), hubspotFromEnv());
  })().catch((e: unknown) => {
    delete g[LEADS_KEY]; // same as getScanService (CQ-6)
    throw e;
  });
  return g[LEADS_KEY];
}
