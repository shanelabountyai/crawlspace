import { MAX_PAGES } from "../crawl/config";
import { GRADE_BANDS, formatScore } from "../report/grade";
import { countOf } from "../report/words";
import type { DiffCaveat } from "./diff";

/**
 * Every sentence of the client audit PDF that the free report does not already have (D-213). Proposed wording; Shane
 * edits before a client sees it. No numbers here except those of the scan and of the rules files.
 */
export const AUDIT_TEXT = {
  tagline: "Agent-readiness audit",
  summary: "Summary",
  startWith: "Start with",
  nothingFound: "Every check that applies to this site passed, so there are no findings and there is nothing to plan.",
  nothingScored: "No check applied to this site, so there is no score.",
  notRendered:
    "At least one page could not be opened in a browser during this scan. The checks that need one were left out of the score, so this report covers less than usual. Scan again before relying on it.",
  grades: `Grades: ${GRADE_BANDS.map((b) => `${b.letter} ${b.min}+`).join(", ")}, F below ${GRADE_BANDS.at(-1)!.min}. Checks that do not apply to this site are left out of the score.`,

  findings: "Findings, ranked by impact",
  findingsIntro: "The first finding takes the most off the overall score. A check that passed in part takes off less than one that failed.",
  evidence: "What the scan found:",
  moreEvidence: (n: number) => `${countOf(n, "more item like these is", "more items like these are")} not listed here.`,

  plan: "Fix plan",
  planIntro:
    "Quick wins usually need one file, tag, label or setting. Larger work usually touches page templates, the cart, registration or request flow, or hosting. The grouping is by kind of change; it is not an estimate for this site, so confirm it with whoever maintains the site.",
  quick: "Quick wins",
  larger: "Larger work",
  noQuick: "No quick wins: every finding is larger work.",
  noLarger: "No larger work: every finding is a quick win.",
  forFinding: (rank: number) => `finding ${rank}`,

  changed: (when: string) => `What changed since ${when}`,
  overallChange: (before: number | null, after: number | null, change: number | null) =>
    change === null
      ? `Overall score: ${formatScore(before)} before, ${formatScore(after)} now. There is no change to give because one of the scans has no score.`
      : `Overall score: ${formatScore(before)} before, ${formatScore(after)} now (${signed(change)}).`,
  categoryChanges: "Categories that moved:",
  noCategoryChange: "No category score moved.",
  fixed: "Fixed",
  improved: "Better, not finished",
  added: "New findings",
  worse: "Worse",
  open: "Still open",
  notComparable: "Not comparable (the check applied in only one of the scans)",
  none: "None.",
  diffLimit: "Results are compared check by check, not page by page. The two scans may have read different pages.",
  caveat: {
    rubric: "The scoring rules changed between the two scans, so part of the score change comes from the rules and not from the site.",
    "site-type": "The site was read as a different type this time, so different checks applied and the scores are not like for like.",
    rendering: "The pages could be opened in a browser in only one of the two scans, so different checks applied and the scores are not like for like.",
    address: "The scan ended at a different address this time (a redirect or a different start page), so the two scans may not describe the same pages.",
  } satisfies Record<DiffCaveat, string>,

  everyCheck: "Every check",
  notApplicable: "Not applicable",

  method: "Method and limits",
  methodRead: `Crawlspace opened the site's home page and followed it to product or event pages and the cart, registration or service request page where it found them, up to ${MAX_PAGES} page requests in all. It obeyed robots.txt, only read pages, submitted no form and signed in nowhere.`,
  methodScore:
    "Each check has a fixed weight. A pass earns all of it, a partial pass earns part of it and a failure earns none. The scores are the share earned, out of 100. The same rules are used for every site, and no AI is used to score.",
  pagesRead: "Pages read:",
  limits: "What this audit does not tell you",
  limitItems: [
    "It describes the pages listed above at the time shown. Other pages, and the same pages on another day, may differ.",
    "Checks marked heuristic are approximations. Checks marked proposed convention look for something that is not an established standard. Read the evidence before acting on either.",
    "It shows whether software agents can read and use the pages. It does not show how many agents visit, and it does not promise more traffic, sales, rankings or mentions in AI answers.",
    "It is not a security, legal, privacy or accessibility audit.",
  ],
} as const;

/** "+4.5", "-4.5" or "no change". */
export function signed(change: number): string {
  return change === 0 ? "no change" : `${change > 0 ? "+" : "-"}${Math.abs(change).toFixed(1)}`;
}
