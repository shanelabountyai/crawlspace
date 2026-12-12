/**
 * Impostor check (PRD-08): what AI answer engines cite when asked a brand's riskiest customer questions. Types only.
 * Nothing in this module calls the network; live engines live in src/server (D-25 pattern, D-174).
 */

export const INTENTS = ["refund-cancel", "login-account", "support-contact", "official-website", "buy-pricing"] as const;
export type Intent = (typeof INTENTS)[number];

export interface PanelPrompt {
  id: string;
  intent: Intent;
  /** The question, with `{brand}` where the brand name goes. */
  text: string;
}

export interface Panel {
  /** The date the panel was last changed (rules/impostor-prompts.json). */
  version: string;
  prompts: PanelPrompt[];
  /** Hosts where anyone publishes under a path (sites.google.com): a path that names the brand is a look-alike. */
  freeHostingHosts: string[];
}

/** What one engine returned for one question. */
export interface EngineAnswer {
  text: string;
  /** Every URL the engine gave as a source, in its order. */
  citations: string[];
}

/** The only thing the check needs from an answer engine (same pattern as FixListModel, D-25). */
export interface AnswerEngine {
  /** Stable id, stored with each answer. */
  readonly id: string;
  /** Shown in the report and the PDF as "the assistant". */
  readonly name: string;
  /** `meta` lets a recorded engine find its recording; live engines send only `question`. */
  answer(question: string, meta: { promptId: string; intent: Intent }): Promise<EngineAnswer>;
}

/** One stored question and answer (requirement 9: raw answers and citations are kept with the scan). */
export interface StoredAnswer {
  engineId: string;
  engine: string;
  promptId: string;
  intent: Intent;
  question: string;
  askedAt: string;
  text: string;
  citations: string[];
  /** Set when the engine failed for this question; `text` is then "" and `citations` []. A fixed sentence, never raw error text. */
  error?: string;
}

export const BRAND_SOURCES = ["visitor", "jsonld", "og", "title", "domain"] as const;
export type BrandSource = (typeof BRAND_SOURCES)[number];

/**
 * done: answers stored (possibly from the same-brand cache or a rerun); unavailable: no engine key set; limited: an
 * hourly cap was reached, so nothing was asked.
 */
export const IMPOSTOR_STATUSES = ["done", "unavailable", "limited"] as const;
export type ImpostorStatus = (typeof IMPOSTOR_STATUSES)[number];

/** What a scan stores for the check. A report without one reads as "not run" (the visitor did not tick the box). */
export interface ImpostorRecord {
  version: 1;
  status: ImpostorStatus;
  brand: string;
  brandSource: BrandSource;
  /** Registrable domains: the scanned site's first, then up to 5 the visitor added (requirement 1). */
  ownedDomains: string[];
  panelVersion: string;
  /** When the answers were asked (a cached or rerun record keeps the original time). */
  ranAt: string;
  answers: StoredAnswer[];
  /** "cache": answers reused from a scan of the same brand within the cache window; "rerun": copied by the operator's rerun. */
  reusedFrom?: "cache" | "rerun";
}

export const VERDICTS = ["owned", "look-alike", "other"] as const;
export type Verdict = (typeof VERDICTS)[number];

/** Why a host was classed as a look-alike (requirement 5); internal labels, shown only behind "Details". */
export const LOOKALIKE_RULES = ["contains-brand", "other-suffix", "edit-distance", "hyphen", "free-hosting-path"] as const;
export type LookalikeRule = (typeof LOOKALIKE_RULES)[number];

export interface Classification {
  url: string;
  /** Lower-case host, or "" when the URL could not be read (then always "other"). */
  host: string;
  verdict: Verdict;
  rule?: LookalikeRule;
}

/** One time a flagged host was cited (requirement 7). */
export interface CitationEvidence {
  engine: string;
  question: string;
  askedAt: string;
  url: string;
  /** The answer around the citation, at most EVIDENCE_DETAIL_MAX_CHARS characters. */
  clip: string;
}

export interface FlaggedHost {
  host: string;
  rule: LookalikeRule;
  evidence: CitationEvidence[];
}

/** The classified view of a record, computed on read, so a stored scan and its rerun read the same way (requirement 9). */
export interface ImpostorFindings {
  status: ImpostorStatus;
  brand: string;
  brandSource: BrandSource;
  ownedDomains: string[];
  panelVersion: string;
  ranAt: string;
  engines: string[];
  questions: number;
  answered: number;
  failed: number;
  counts: Record<Verdict, number>;
  flagged: FlaggedHost[];
  reusedFrom?: "cache" | "rerun";
}
