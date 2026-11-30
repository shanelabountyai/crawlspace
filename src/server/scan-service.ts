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

export type SubmitResult = { ok: true; id: string; url: string } | { ok: false; status: 400 | 429; error: string };

export interface SubmitOptions {
  /** The bucket this submit is counted in: `clientKey(req)` (D-78). Absent → the shared bucket. */
  client?: string;
  /** The signed-in operator's rerun (D-40): not counted against the hourly limits. The queue limit still applies. */
  operator?: boolean;
}

export interface ScanServiceDeps {
  crawl?: Pick<CrawlOptions, "guard" | "render" | "renderer">;
  model?: FixListModel | null;
  queueLimit?: number;
  /** Hourly limits (PRD-03). Absent → none: production always passes them (`resolveDeps`). */
  limits?: ScanLimits;
  /** Milliseconds, for the limit windows (tests). */
  now?: () => number;
}

/** The bucket of a request whose address is unknown; the same word operator sign-in uses (D-78). */
const SHARED = "shared";
const ALL = "all";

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
 */
export class ScanService {
  private chain: Promise<void> = Promise.resolve();
  private pending = 0;
  private readonly perClient = new WindowCounter(HOUR_MS);
  private readonly total = new WindowCounter(HOUR_MS);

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
    // From here to the reservations nothing is awaited.
    const limits = opts.operator ? {} : (this.deps.limits ?? {});
    const now = this.now();
    const client = opts.client ?? SHARED;
    if (limits.perClientPerHour !== undefined && this.perClient.count(client, now) >= limits.perClientPerHour) return { ok: false, status: 429, error: SCAN_LIMIT_TEXT.hourly };
    if (limits.totalPerHour !== undefined && this.total.count(ALL, now) >= limits.totalPerHour) return { ok: false, status: 429, error: SCAN_LIMIT_TEXT.hourly };
    if (this.pending >= (this.deps.queueLimit ?? QUEUE_LIMIT)) return { ok: false, status: 429, error: SCAN_LIMIT_TEXT.busy };
    // Take the slot before the first await, so submits that arrive together cannot all pass the check (review 2026-11-20, CQ-1)
    this.pending++;
    const giveBack = [limits.perClientPerHour !== undefined ? this.perClient.take(client, now) : null, limits.totalPerHour !== undefined ? this.total.take(ALL, now) : null];
    let id: string;
    try {
      id = await this.store.create(url);
    } catch (e) {
      this.pending--;
      for (const give of giveBack) give?.();
      throw e;
    }
    this.chain = this.chain.then(() => this.run(id, url)).finally(() => {
      this.pending--;
    });
    return { ok: true, id, url };
  }

  /** Resolves when every queued scan has finished (tests). */
  idle(): Promise<void> {
    return this.chain;
  }

  private async run(id: string, url: string): Promise<void> {
    try {
      await this.store.markRunning(id);
      const { card, report } = await scanUrl(url, { ...(this.deps.crawl ?? {}) });
      const fixList = await generateFixList(card, { model: this.deps.model ?? null });
      await this.store.markDone(id, card, fixList, summariseCrawl(report));
    } catch (e) {
      const why = e instanceof CrawlRefused || e instanceof SsrfError ? `refused: ${message(e)}` : `scan failed: ${message(e)}`;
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
