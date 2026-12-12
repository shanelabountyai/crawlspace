import {
  askPanel,
  brandFromSnapshot,
  compact,
  loadPanel,
  normaliseBrand,
  parseExtraDomains,
  registrableDomain,
  type AnswerEngine,
  type BrandSource,
  type ImpostorRecord,
  type Panel,
  type StoredAnswer,
} from "@/lib/impostor";
import { IMPOSTOR_FORM_TEXT } from "@/lib/report/words";
import type { Snapshot } from "@/lib/snapshot";
import { HOUR_MS, WindowCounter, type ImpostorLimits } from "./limits";

/** What the visitor asked for when they ticked the box (PRD-08 requirements 1 and 2; D-174 3a). */
export interface ImpostorRequest {
  /** The visitor's correction of the brand name, already normalised; absent → read from the site. */
  brand?: string | null;
  /** Extra owned registrable domains, already parsed (at most 5). */
  extraDomains?: string[];
  /** The operator's rerun of a scan that had a check: its stored answers are used, no engine is asked (requirement 9). */
  rerunOf?: ImpostorRecord;
}

type Cached = { at: number; ranAt: string; answers: StoredAnswer[] };

/**
 * The impostor check for one scan. Order: an operator rerun copies the stored answers; no engine configured →
 * "unavailable"; a check of the same brand within the cache window → its answers; an hourly cap reached → "limited";
 * else every engine is asked the panel. Caps and cache are in memory on the one instance, like the scan limits (D-29,
 * D-70): a restart starts them from zero. The check never fails the scan.
 */
export class ImpostorService {
  private readonly perClient = new WindowCounter(HOUR_MS);
  private readonly total = new WindowCounter(HOUR_MS);
  private readonly cache = new Map<string, Cached>();

  constructor(
    readonly engines: readonly AnswerEngine[],
    private readonly limits: ImpostorLimits = {},
    private readonly opts: { now?: () => number; panel?: Panel; log?: (message: string, cause?: unknown) => void } = {},
  ) {}

  private now(): number {
    return (this.opts.now ?? Date.now)();
  }

  async run(req: ImpostorRequest, snapshot: Snapshot, client = "shared"): Promise<ImpostorRecord> {
    if (req.rerunOf) return { ...req.rerunOf, answers: req.rerunOf.answers.map((a) => ({ ...a, citations: [...a.citations] })), reusedFrom: "rerun" };
    const panel = this.opts.panel ?? loadPanel();
    let brand: string;
    let brandSource: BrandSource;
    if (req.brand) {
      brand = req.brand;
      brandSource = "visitor";
    } else {
      ({ brand, source: brandSource } = brandFromSnapshot(snapshot));
    }
    let host = "";
    try {
      host = new URL(snapshot.url).hostname.toLowerCase();
    } catch {
      host = "";
    }
    const site = registrableDomain(host) ?? host;
    const ownedDomains = [...new Set([site, ...(req.extraDomains ?? [])].filter(Boolean))];
    const now = this.now();
    const base: ImpostorRecord = { version: 1, status: "done", brand, brandSource, ownedDomains, panelVersion: panel.version, ranAt: new Date(now).toISOString(), answers: [] };

    if (this.engines.length === 0) return { ...base, status: "unavailable" };

    const key = `${panel.version}|${compact(brand)}`;
    const cacheMs = this.limits.cacheMs ?? 0;
    const hit = cacheMs > 0 ? this.cache.get(key) : undefined;
    if (hit && now - hit.at < cacheMs) return { ...base, ranAt: hit.ranAt, answers: hit.answers.map((a) => ({ ...a, citations: [...a.citations] })), reusedFrom: "cache" };

    // Check and take both places in one synchronous step (the D-92 pattern)
    const { perClientPerHour, totalPerHour } = this.limits;
    if (perClientPerHour !== undefined && this.perClient.count(client, now) >= perClientPerHour) return { ...base, status: "limited" };
    if (totalPerHour !== undefined && this.total.count("all", now) >= totalPerHour) return { ...base, status: "limited" };
    if (perClientPerHour !== undefined) this.perClient.take(client, now);
    if (totalPerHour !== undefined) this.total.take("all", now);

    const answers = await askPanel(this.engines, panel, brand, { now: () => new Date(this.now()), log: this.opts.log });
    if (cacheMs > 0 && answers.some((a) => !a.error)) {
      for (const [k, v] of this.cache) if (now - v.at >= cacheMs) this.cache.delete(k);
      this.cache.set(key, { at: now, ranAt: base.ranAt, answers });
    }
    return { ...base, answers };
  }
}

export type ImpostorFormResult = { ok: true; request?: ImpostorRequest } | { ok: false; error: string };

/**
 * The scan form's impostor fields (PRD-08 requirements 1 and 2). Ticked means JSON `true` or the form value "yes";
 * anything else is unticked, and then the brand and domain fields are ignored, so the scan is exactly as before
 * (D-174 3a). Errors are fixed sentences (IMPOSTOR_FORM_TEXT), never the visitor's own words.
 */
export function impostorRequestFrom(fields: { impostor?: unknown; brand?: unknown; domains?: unknown }): ImpostorFormResult {
  if (fields.impostor !== true && fields.impostor !== "yes") return { ok: true };
  let brand: string | null = null;
  if (typeof fields.brand === "string" && fields.brand.trim()) {
    brand = normaliseBrand(fields.brand);
    if (!brand) return { ok: false, error: IMPOSTOR_FORM_TEXT.brandError };
  } else if (fields.brand !== undefined && fields.brand !== null && typeof fields.brand !== "string") {
    return { ok: false, error: IMPOSTOR_FORM_TEXT.brandError };
  }
  const domains = parseExtraDomains(typeof fields.domains === "string" && !fields.domains.trim() ? undefined : fields.domains);
  if (!domains.ok) return { ok: false, error: IMPOSTOR_FORM_TEXT.domainsError };
  return { ok: true, request: { brand, extraDomains: domains.domains } };
}
