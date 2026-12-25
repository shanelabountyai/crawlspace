# Crawlspace — PRDs from the 2026-11-20 review

Source: `docs/REVIEW-2026-11-20.md` (PO ranking, approved by Shane with his 11 decisions). Priority order. Sizes are
estimates. Not covered by a PRD: ranks 3, 4, 5, 6, 11, 12, 13 (fixed on PR #11, D-92..D-97), rank 2 (fixed on PR #12,
D-100), rank 1 (Shane's live smoke test), ranks 32-34 (SEC-7, CQ-11, NEXT 7b: chores).

| PRD | Title | Review items (rank: lens IDs) | Size | Depends on | Status |
|---|---|---|---|---|---|
| [PRD-01](PRD-01-browser-isolation.md) | Headless browser isolation | 14: SEC-2 (SEC-1 done in PR #12) | M (A) / L (B) | PR #12 merged; rank 1 smoke test; CI `docker` job | Phase A built and merged (PR #16, 2026-11-23); Phase B not started |
| [PRD-02](PRD-02-crawl-correctness.md) | Crawl correctness and politeness | 15: CQ-2, CQ-9; 16: CQ-3, UX-1 (crawler); 17 (part): CQ-8; 27: UX-5; 28: SEC-8 | M | Shane's OK on scoring-adjacent behaviour: **met** (given 2026-11-23, D-115); PR #12 / PRD-01 (`render.ts`): merged; rank 1: done 2026-11-20 | Built and merged (PR #17, 2026-11-24) |
| [PRD-03](PRD-03-abuse-capacity-retention.md) | Abuse limits, capacity and retention | 17: SEC-3, SEC-6, NEXT 4; 18: CQ-5; 19: CQ-7; 22 (part): SEC-9 | M | `CRAWLSPACE_TRUSTED_PROXY_HOPS` set on Render (Shane, Decision 6a): **still open**; limit numbers from Shane: given (D-127); PRD-04 wording | Built (2026-11-30, D-127 to D-137); see the PRD's status line for what is left out |
| [PRD-04](PRD-04-report-copy.md) | Report and fix-list copy | 7: UX-2, DS-6; 8: UX-1 (note); 22: UX-4, UX-6, UX-11, A11Y-6; 23: UX-8; 24: CQ-10 | M | Shane's wording: **proposed, his to edit before deploying**; Shane's OK for evidence pass/fail in checks: given (D-138); `ANTHROPIC_API_KEY` (Decision 1a) | Built (2026-11-30, D-138 to D-146); wording list in the PR |
| [PRD-05](PRD-05-visual-a11y-polish.md) | Visual and accessibility polish | 21: DS-1, UX-7, A11Y-5; 25: DS-3, DS-4; 26: A11Y-4; 29: DS-5, DS-8, DS-9, DS-10; 30: DS-7; 31: A11Y-3 | M | PRD-04 (shared elements); D-60 amendment for A11Y-3: **given** (D-149, D-150) | Built (2026-12-04, D-149 to D-158); see the PRD's status line for what is narrowed |
| [PRD-06](PRD-06-demo-dogfood.md) | Demo script and dogfood assets | 10 (restructure): UX-9; 20: UX-10 | S-M | Shane-owned domain for the example scan (D-18): **given**, labintelligence.co (D-159); Shane's robots/llms text: **proposed, his to edit** (D-163); rank 1 | Built except the example scan and the live self-scan (2026-12-04, D-159 to D-165); both are Shane's hand steps |
| [PRD-07](PRD-07-path-scoped-scans.md) | Path-scoped scans | not from the review: Shane's live self-scan, 2026-12-05 (D-167) | M | Shane's answers to its section 7 (scoring-adjacent): **given** (D-168) | Built (2026-12-05, D-169) and merged (PR #26, 2026-12-05); included in the 046ff9c deploy of 2026-12-07 |
| [PRD-08](PRD-08-impostor-check.md) | Impostor check (AI answers citing look-alike sites) | not from the review: Scrunch webinar, 2026-12-09 (D-173) | L | Shane's answers to its section 7: **given** (D-174, D-175) | Built (2026-12-12, D-176 to D-188); post-merge review 2026-12-12 ([report](../reviews/prd-08-postmerge-2026-12-12.md), fixes D-189 to D-195, merged in PR #35, 2026-12-14); deployed by Shane 2026-12-14 with no engine key on Render (D-174), so it cannot run live; wording is Shane's to edit; one live adapter (Perplexity), two left out (D-179) |
| [PRD-09](PRD-09-ownership-questionnaire.md) | Ownership questionnaire (people half of the Agent-Readiness Diagnostic) | not from the review: Shane's diagnostic choices, Oct 27 and Nov 21 2026 | M | Shane's DRAFT copy and section 14 decisions before the flag is set | Built behind `CRAWLSPACE_OWNERSHIP_ENABLED`, off by default (2026-12-15, D-200 to D-209); draft PR, not merged, not deployed |

Rank 9 (PDF gate moved after "Fix these first", Decision 4b, no new copy): built on branch `leadmagnet/2026-11-21`
(D-102) and merged (PR #15, 2026-11-21).
