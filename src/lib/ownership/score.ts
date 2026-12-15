import { OWNERSHIP_QUESTIONS, OWNERSHIP_VERSION, PILLARS, type Pillar } from "./questionnaire";

/**
 * Scoring for the ownership questionnaire and the combined band (PRD-09 sections 5 and 6). Pure, no clock, no
 * network, no floats in the arithmetic: scores are kept in tenths of a point as integers and every division rounds
 * half up (`roundHalfUpDiv`). The agent-readiness /100 score is only read, never changed (D-174 2a, PRD-09 section 3).
 */

/** Weights of the combined band, in percent (Shane's standing decision, Oct 27 and Nov 21 2026). */
export const OWNERSHIP_WEIGHT = 60;
export const TECHNICAL_WEIGHT = 40;

export const BANDS = ["strong", "developing", "early", "not-started"] as const;
export type Band = (typeof BANDS)[number];

/** Lowest score, in tenths, that reaches each band; highest band first. DRAFT numbers, Shane's to change (D-198 item 3). */
export const BAND_FLOORS_TENTHS: readonly { band: Band; floor: number }[] = Object.freeze([
  { band: "strong", floor: 750 },
  { band: "developing", floor: 500 },
  { band: "early", floor: 250 },
  { band: "not-started", floor: 0 },
]);

/** a / b rounded half up, for a ≥ 0 and b > 0 integers. */
export function roundHalfUpDiv(a: number, b: number): number {
  return Math.floor((2 * a + b) / (2 * b));
}

export function bandFor(tenths: number): Band {
  for (const { band, floor } of BAND_FLOORS_TENTHS) if (tenths >= floor) return band;
  return "not-started";
}

/** Question id → the index of the chosen option (0 to 3), which is also its points. */
export type OwnershipAnswers = Record<string, number>;

/** What is stored with the scan (PRD-09 section 10): the version and the answers, nothing else. */
export interface OwnershipRecord {
  version: number;
  answers: OwnershipAnswers;
}

export interface PillarScore {
  points: number;
  max: number;
  tenths: number;
}

export interface OwnershipScore extends PillarScore {
  band: Band;
  pillars: Record<Pillar, PillarScore>;
}

const isAnswer = (v: unknown): number | null => {
  if (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 3) return v;
  if (typeof v === "string" && /^[0-3]$/.test(v)) return Number(v);
  return null;
};

export type ParseResult = { ok: true; answers: OwnershipAnswers } | { ok: false };

/** Every question must be answered with 0 to 3; keys that are not questions are dropped (PRD-09 section 4). */
export function parseOwnershipAnswers(input: unknown): ParseResult {
  if (!input || typeof input !== "object" || Array.isArray(input)) return { ok: false };
  const src = input as Record<string, unknown>;
  const answers: OwnershipAnswers = {};
  for (const q of OWNERSHIP_QUESTIONS) {
    const v = Object.prototype.hasOwnProperty.call(src, q.id) ? isAnswer(src[q.id]) : null;
    if (v === null) return { ok: false };
    answers[q.id] = v;
  }
  return { ok: true, answers };
}

/** Each question is worth 0 to 3 points, all questions weigh the same (D-198 item 2). Assumes complete answers. */
export function scoreOwnership(answers: OwnershipAnswers): OwnershipScore {
  const pillars = Object.fromEntries(PILLARS.map((p) => [p, { points: 0, max: 0, tenths: 0 }])) as Record<Pillar, PillarScore>;
  let points = 0;
  let max = 0;
  for (const q of OWNERSHIP_QUESTIONS) {
    const v = answers[q.id] ?? 0;
    points += v;
    max += 3;
    pillars[q.pillar].points += v;
    pillars[q.pillar].max += 3;
  }
  for (const p of PILLARS) pillars[p].tenths = pillars[p].max ? roundHalfUpDiv(pillars[p].points * 1000, pillars[p].max) : 0;
  const tenths = max ? roundHalfUpDiv(points * 1000, max) : 0;
  return { points, max, tenths, band: bandFor(tenths), pillars };
}

export interface CombinedResult {
  ownershipTenths: number;
  technicalTenths: number;
  tenths: number;
  band: Band;
}

/**
 * The combined band (PRD-09 section 6): 60 % ownership, 40 % the existing agent-readiness score, both out of 100.
 * Null when the scan has no technical score (no check applied to the site): no band is made up from one half.
 */
export function combineBand(ownershipTenths: number, technicalScore: number | null): CombinedResult | null {
  if (technicalScore === null || !Number.isFinite(technicalScore)) return null;
  const technicalTenths = Math.max(0, Math.min(1000, Math.round(technicalScore * 10)));
  const tenths = roundHalfUpDiv(OWNERSHIP_WEIGHT * ownershipTenths + TECHNICAL_WEIGHT * technicalTenths, 100);
  return { ownershipTenths, technicalTenths, tenths, band: bandFor(tenths) };
}

/** A stored record of this questionnaire version with every question answered, or null (read as "not answered"). */
export function readOwnershipRecord(value: unknown): OwnershipRecord | null {
  const r = value as Partial<OwnershipRecord> | null | undefined;
  if (!r || typeof r !== "object" || r.version !== OWNERSHIP_VERSION) return null;
  const parsed = parseOwnershipAnswers(r.answers);
  return parsed.ok ? { version: OWNERSHIP_VERSION, answers: parsed.answers } : null;
}

/** What the report page, the public JSON and the PDF's summary show (PRD-09 section 7). No per-question answers. */
export interface OwnershipSummary {
  version: number;
  ownership: { score: number; band: Band };
  technical: { score: number | null };
  combined: { score: number; band: Band } | null;
  weights: { ownership: number; technical: number };
}

export function summariseOwnership(record: OwnershipRecord, technicalScore: number | null): OwnershipSummary {
  const s = scoreOwnership(record.answers);
  const c = combineBand(s.tenths, technicalScore);
  return {
    version: record.version,
    ownership: { score: s.tenths / 10, band: s.band },
    technical: { score: technicalScore },
    combined: c ? { score: c.tenths / 10, band: c.band } : null,
    weights: { ownership: OWNERSHIP_WEIGHT, technical: TECHNICAL_WEIGHT },
  };
}

/** A HubSpot Forms API field (contact object, `objectTypeId` "0-1", as the email field already is in `hubspot.ts`). */
export interface HubSpotField {
  objectTypeId: "0-1";
  name: string;
  value: string;
}

/** The contact properties PRD-09 section 9 lists, by internal name. Shane creates them in HubSpot before turning this on. */
export const HUBSPOT_OWNERSHIP_PROPERTIES = [
  "crawlspace_ownership_score",
  "crawlspace_ownership_band",
  "crawlspace_technical_score",
  "crawlspace_combined_score",
  "crawlspace_combined_band",
  "crawlspace_ownership_answers",
] as const;

const fmt = (n: number) => n.toFixed(1);

/** Pure mapping for the HubSpot submission (PRD-09 section 9). Technical and combined fields only when there is a technical score. */
export function hubspotOwnershipFields(record: OwnershipRecord, s: OwnershipSummary): HubSpotField[] {
  const f = (name: (typeof HUBSPOT_OWNERSHIP_PROPERTIES)[number], value: string): HubSpotField => ({ objectTypeId: "0-1", name, value });
  const out = [f("crawlspace_ownership_score", fmt(s.ownership.score)), f("crawlspace_ownership_band", s.ownership.band)];
  if (s.technical.score !== null && s.combined) {
    out.push(f("crawlspace_technical_score", fmt(s.technical.score)), f("crawlspace_combined_score", fmt(s.combined.score)), f("crawlspace_combined_band", s.combined.band));
  }
  out.push(f("crawlspace_ownership_answers", `v${record.version};${OWNERSHIP_QUESTIONS.map((q) => `${q.id}=${record.answers[q.id] ?? ""}`).join(";")}`));
  return out;
}
