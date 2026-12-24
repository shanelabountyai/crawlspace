import { CATEGORIES, type Category, type CheckResult } from "../checks/types";
import { sameSite } from "../crawl/discover";
import type { Status } from "../rules";
import type { AuditRecord } from "./record";

/** One check whose result differs between the two scans, or that is still open. */
export interface CheckChange {
  checkId: string;
  title: string;
  before: Status | null;
  after: Status | null;
}

/** Reasons to read the score change with care. */
export type DiffCaveat = "rubric" | "site-type" | "rendering" | "address";

export interface AuditDiff {
  beforeAt: string;
  afterAt: string;
  overall: { before: number | null; after: number | null; change: number | null };
  categories: Record<Category, { before: number | null; after: number | null; change: number | null }>;
  /** Failed or partial before, passing now. */
  fixed: CheckChange[];
  /** Failed before, passing in part now. */
  improved: CheckChange[];
  /** Passing before, failed or partial now. */
  added: CheckChange[];
  /** Passing in part before, failed now. */
  worse: CheckChange[];
  /** The same failed or partial result in both scans. */
  open: CheckChange[];
  /** The check applied in only one of the two scans, so it is neither fixed nor new. */
  notComparable: CheckChange[];
  caveats: DiffCaveat[];
}

const delta = (before: number | null, after: number | null) => ({
  before,
  after,
  change: before === null || after === null ? null : Math.round((after - before) * 10) / 10,
});

const scopeOf = (r: AuditRecord) => r.crawl.scope?.path ?? "/";

/**
 * Whether two saved scans are of the same site: same host (ignoring `www.`) as scanned or as entered, so a site that
 * now redirects elsewhere still matches, and not two different apps under paths of one host (PRD-07).
 */
export function sameTarget(a: AuditRecord, b: AuditRecord): boolean {
  if (scopeOf(a) !== "/" && scopeOf(b) !== "/" && scopeOf(a) !== scopeOf(b)) return false;
  return sameSite(a.scorecard.url, b.scorecard.url) || sameSite(a.enteredUrl, b.enteredUrl);
}

/**
 * What changed between two scans of one site (D-218). Pure. Statuses are compared check by check; nothing is scored
 * again. Throws when the scans are of different sites or are not in order.
 */
export function diffScans(before: AuditRecord, after: AuditRecord): AuditDiff {
  const b = before.scorecard;
  const a = after.scorecard;
  if (!sameTarget(before, after)) throw new Error(`the two scans are of different sites: ${b.url} and ${a.url}`);
  if (Date.parse(b.fetchedAt) >= Date.parse(a.fetchedAt)) throw new Error(`the earlier scan (${b.fetchedAt}) is not older than this one (${a.fetchedAt})`);

  const out: AuditDiff = {
    beforeAt: b.fetchedAt,
    afterAt: a.fetchedAt,
    overall: delta(b.overall, a.overall),
    categories: Object.fromEntries((Object.keys(CATEGORIES) as Category[]).map((k) => [k, delta(b.categories[k], a.categories[k])])) as AuditDiff["categories"],
    fixed: [],
    improved: [],
    added: [],
    worse: [],
    open: [],
    notComparable: [],
    caveats: [],
  };

  const old = new Map<string, CheckResult>(b.checks.map((c) => [c.id, c]));
  const now = new Map<string, CheckResult>(a.checks.map((c) => [c.id, c]));
  const applies = (s: Status | null) => s !== null && s !== "not-applicable";
  for (const id of new Set([...now.keys(), ...old.keys()])) {
    const was = old.get(id)?.status ?? null;
    const is = now.get(id)?.status ?? null;
    const change: CheckChange = { checkId: id, title: (now.get(id) ?? old.get(id))!.title, before: was, after: is };
    if (!applies(was) || !applies(is)) {
      if (applies(was) || applies(is)) out.notComparable.push(change);
    } else if (was === is) {
      if (is !== "pass") out.open.push(change);
    } else if (is === "pass") out.fixed.push(change);
    else if (was === "pass") out.added.push(change);
    else if (is === "partial") out.improved.push(change);
    else out.worse.push(change);
  }

  if (b.rubricVersion !== a.rubricVersion || a.checks.some((c) => old.get(c.id)?.weight !== c.weight) || b.checks.some((c) => !now.has(c.id))) out.caveats.push("rubric");
  if (b.siteType !== a.siteType) out.caveats.push("site-type");
  if ((before.crawl.rendered ?? true) !== (after.crawl.rendered ?? true)) out.caveats.push("rendering");
  if (!sameSite(b.url, a.url) || scopeOf(before) !== scopeOf(after)) out.caveats.push("address");
  return out;
}
