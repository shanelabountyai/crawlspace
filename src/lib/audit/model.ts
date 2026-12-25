import type { CheckResult, Evidence } from "../checks/types";
import { fixInputs, pointsLost, templateFix, TEMPLATES, type FixItem } from "../fixlist";
import { loadWeights, type Weights } from "../rules";
import { diffScans, type AuditDiff } from "./diff";
import { effortOf, type Effort } from "./effort";
import type { AuditRecord } from "./record";

export interface Finding {
  /** 1 = takes the most off the overall score. The fix plan refers to findings by this number. */
  rank: number;
  check: CheckResult;
  /** Why it matters. The evidence is listed on its own, so a template's sentence is used without its quotes. */
  why: string;
  /** What the scan found wrong, in the order the check reported it. */
  evidence: Evidence[];
  fix: FixItem;
  effort: Effort;
}

export interface AuditReport {
  record: AuditRecord;
  findings: Finding[];
  plan: { quick: Finding[]; larger: Finding[] };
  counts: { pass: number; partial: number; fail: number; notApplicable: number };
  diff: AuditDiff | null;
}

/**
 * The client audit's content from one saved scan, plus an earlier scan of the same site when there is one. Pure. The
 * scores, statuses, weights and fix wording are the scan's own; nothing is scored here. Findings are ordered by
 * `pointsLost` (D-30, D-214) whoever wrote the fixes, so the order means the same thing in every client's report.
 */
export function buildAudit(record: AuditRecord, previous: AuditRecord | null = null, weights: Weights = loadWeights()): AuditReport {
  const { checks } = record.scorecard;
  const byId = new Map(checks.map((c) => [c.id, c]));
  const fixes = new Map(record.fixList.items.map((f) => [f.checkId, f]));
  const findings = fixInputs(record.scorecard)
    .map((input, order) => ({ input, order, lost: pointsLost(input, weights) }))
    .sort((a, b) => b.lost - a.lost || a.order - b.order)
    .map(({ input }, i): Finding => {
      const fix = fixes.get(input.checkId) ?? templateFix(input);
      const wrong = input.evidence.filter((e) => e.summary || e.passed === false);
      return {
        rank: i + 1,
        check: byId.get(input.checkId)!,
        why: fix.source === "template" ? TEMPLATES[input.checkId]!.why : fix.why,
        evidence: wrong.length ? wrong : input.evidence,
        fix,
        effort: effortOf(input.checkId),
      };
    });
  const count = (s: CheckResult["status"]) => checks.filter((c) => c.status === s).length;
  return {
    record,
    findings,
    plan: { quick: findings.filter((f) => f.effort === "quick"), larger: findings.filter((f) => f.effort === "larger") },
    counts: { pass: count("pass"), partial: count("partial"), fail: count("fail"), notApplicable: count("not-applicable") },
    diff: previous ? diffScans(previous, record) : null,
  };
}
