import { z } from "zod";
import { CATEGORIES, type Category } from "../checks/types";
import type { FixList } from "../fixlist/types";
import { DROP_REASONS } from "../fixlist/types";
import { STATUSES } from "../rules";
import type { Scorecard } from "../scan";
import { PAGE_KINDS, SITE_TYPES } from "../snapshot/schema";

/**
 * One finished scan as the audit keeps it on disk (`scan.json`, D-216): the scorecard, the fix list and what the crawl
 * did. No page HTML (D-29). The client PDF is drawn from it, and next month's re-scan is compared with it.
 */
export interface AuditRecord {
  version: 1;
  /** The address as it was in the list. */
  enteredUrl: string;
  scorecard: Scorecard;
  fixList: FixList;
  crawl: {
    pageRequests: number;
    assetRequests: number;
    blockedBrowserRequests: number;
    skipped: { url: string; reason: string }[];
    notes: string[];
    /** False when the browser checks could not run; absent reads as true. */
    rendered?: boolean;
    scope?: { path: string; rootStatus: number };
  };
  /** The pages the scores come from. */
  pages: { url: string; kind: (typeof PAGE_KINDS)[number]; status: number }[];
}

const score = z.number().min(0).max(100).nullable();
const EvidenceSchema = z.object({
  url: z.string().optional(),
  selector: z.string().optional(),
  line: z.number().optional(),
  detail: z.string(),
  technical: z.string().optional(),
  passed: z.boolean().optional(),
  summary: z.literal(true).optional(),
});
const CATEGORY_KEYS = Object.keys(CATEGORIES) as [Category, ...Category[]];

export const AuditRecordSchema = z.object({
  version: z.literal(1),
  enteredUrl: z.string().min(1),
  scorecard: z.object({
    url: z.url(),
    fetchedAt: z.iso.datetime({ offset: true }),
    siteType: z.enum(SITE_TYPES),
    siteTypeSource: z.enum(["override", "jsonld-raw", "jsonld-rendered", "page-kinds", "service-wording", "default"]),
    rubricVersion: z.number().int(),
    overall: score,
    categories: z.record(z.enum(CATEGORY_KEYS), score),
    checks: z.array(
      z.object({
        id: z.string().regex(/^[A-F]\d+$/),
        category: z.enum(CATEGORY_KEYS),
        title: z.string(),
        label: z.enum(["heuristic", "proposed convention"]).optional(),
        weight: z.number().nonnegative(),
        status: z.enum(STATUSES),
        evidence: z.array(EvidenceSchema),
      }),
    ),
  }),
  fixList: z.object({
    source: z.enum(["llm", "mixed", "template"]),
    items: z.array(
      z.object({
        checkId: z.string(),
        title: z.string(),
        why: z.string(),
        how: z.string(),
        evidenceUrls: z.array(z.string()),
        source: z.enum(["llm", "template"]),
      }),
    ),
    dropped: z.object({
      total: z.number(),
      byReason: z.record(z.enum(DROP_REASONS), z.number()),
      items: z.array(z.object({ reason: z.enum(DROP_REASONS), detail: z.string() })),
    }),
    note: z.string().optional(),
  }),
  crawl: z.object({
    pageRequests: z.number(),
    assetRequests: z.number(),
    blockedBrowserRequests: z.number(),
    skipped: z.array(z.object({ url: z.string(), reason: z.string() })),
    notes: z.array(z.string()),
    rendered: z.boolean().optional(),
    scope: z.object({ path: z.string(), rootStatus: z.number() }).optional(),
  }),
  pages: z.array(z.object({ url: z.string(), kind: z.enum(PAGE_KINDS), status: z.number() })),
});

/** Read a saved `scan.json`. Throws a one-line error when it is not one. */
export function parseAuditRecord(json: string): AuditRecord {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    throw new Error("not a saved scan: the file is not JSON");
  }
  const r = AuditRecordSchema.safeParse(data);
  if (!r.success) {
    const first = r.error.issues[0];
    throw new Error(`not a saved scan: ${first ? `${first.path.join(".") || "file"}: ${first.message}` : "unexpected shape"}`);
  }
  return r.data;
}
