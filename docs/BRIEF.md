# Crawlspace in Brief

Build-log #25. A sample build by Shane LaBounty for Lab Intelligence, on synthetic test sites plus sites Shane owns.
Lab Intelligence has no clients; nothing here describes a customer, a user count or a business result. Written
2026-12-12 from the repository at main 575505b. Every statement names the file, decision (D-) or pull request (PR #)
it rests on; anything the repo does not show is marked **not verified**.

## At a glance

| Question | Answer |
|---|---|
| **Who it is for** | A marketer, ecommerce owner or event owner who wants to know whether AI agents can read and act on their site (`docs/PRD.md` §2). Shane is the operator. The tool is a lead magnet and portfolio piece for Lab Intelligence (`docs/PRD.md` §1). |
| **What was decided** | One public tool with no accounts (D-01). Real browser rendering, because "readable without JavaScript" needs both views (D-02). A score over 100 plus an A–F grade per category (D-34). The on-screen report is free; only the PDF asks for an email (D-35). Leads are stored locally; HubSpot is off unless switched on (D-36). Hosted on Render, served at a path of Lab Intelligence's site through a Cloudflare Worker (D-65, D-147). No AI key on Render by Shane's choice, so the live fix list comes from written templates ("Imported from chat", `docs/DECISIONS.md`). |
| **What was left out** | Submitting forms or checkouts, logged-in areas, more than one site per request, scheduled rescans, a public leaderboard of other companies' scores (`docs/PRD.md` §5). Scores of other companies' sites in the repo (D-06). A list of AI crawler names, until each is checked against official documentation (D-10): check A2 shows "not applicable" on real scans. A site-type picker, emailed PDFs and "up to +N points" promises (D-51 to D-53). The impostor check's live answer engines on Render (D-174). |
| **The complete journey** | Paste an address and press **Scan my site** → a progress screen while it reads up to 15 public pages, one a second, obeying robots.txt and never submitting a form → the report: score over 100, a readiness word, six letter grades (Access, Readable without JS, Structured data, Machine guidance, Actionability, Speed) → "Fix these first", each fix naming the page and the check it came from → "Take this report to your team": an email address downloads a branded PDF. Optionally, a ticked box adds a check of which sites AI assistants cite for the brand (PRD-08, merged, **not deployed**). Source: `docs/DEMO.md` stops 1–5, `README.md`. |
| **Why someone comes back in week three** | **Not designed for, and not verified.** There are no accounts, reminders or scheduled rescans (`docs/PRD.md` §5). The only return path in the product is choosing to scan the same site again after making fixes; a report link stays readable for 90 days, then its contents are emptied (PRD-03, D-131). No return visits have been measured. |
| **Design** | The look comes from a Claude Design canvas export in `docs/design/` (tokens, light and dark, D-48). Every status is a word, then a glyph, then a colour, never colour alone (D-56). The browser tests require zero axe accessibility violations on nine screens in both colour schemes (`docs/PRD.md` §9, DR-3; `e2e/a11y.spec.ts`). Polished further in PRD-05 (PR #23, D-149 to D-158). Not checked with a real screen reader, a real phone, Safari or Firefox (`NEXT.md`, PRD-05 section). |

## What it is

Point it at a website and it returns a scorecard of how well AI agents can read and act on the site, plus a ranked
fix list (`README.md`). It runs 18 checks in six categories; each check is a fixed rule over the pages it read, and
checks that do not apply are left out of the score instead of counting as passes (`docs/PRD.md` §3, D-11,
`rules/weights.json`).

## What was built

| Stage | What landed | Where |
|---|---|---|
| Engine | The 18 checks and scoring, tested against synthetic sites, each with its expected scorecard (10 sites today) | PR #1; `fixtures/sites/` |
| Crawler | Polite reading of a real site with a guard against private network addresses | PR #2; D-20, D-22 |
| Web app | Form, progress, report, fix list with a validator that drops invented suggestions, storage | PR #3; D-28, D-29 |
| Lead capture and operator page | PDF behind an email field, password-protected operator page, CSV export | PR #5; D-33 to D-40 |
| Design pass | The Claude Design look, the screens the design did not cover, three independent reviews | PR #6 |
| Launch | Docker image, Render blueprint, first public release 2026-11-19 | PR #7, PR #9; D-65; `docs/RELEASE_NOTES.md` |
| Review and fixes | Five-lens review (48 findings, 0 blockers), then PRD-01 to PRD-07 built in order | PR #11 to PR #26; `docs/REVIEW-2026-11-20.md`; `docs/prds/README.md` |
| Scoring itself | Crawlspace's own live page scored 75.6, then 95.1, then 100 after adding its own metadata and a robots.txt redirect | PR #27 to PR #31; D-170, D-172; `docs/DEMO.md` |
| Impostor check | Opt-in check of which sites AI assistants cite for a brand, on recorded answers; separate from the score | PR #32, PR #33; D-173 to D-188 |

## Decisions that shaped it

- **Every judgment call is a numbered decision** with options and who can change it: 188 rows before this write-up
  (`docs/DECISIONS.md`).
- **Five rules are tests, not intentions** (`tests/invariants/`, `docs/PRD.md` §7): same input gives the same score
  (CS-01); polite crawling, GET only, 15 pages, 1 request a second (CS-02); private addresses refused (CS-03); a fix
  that cites a check or page the scan did not produce is dropped (CS-04); not-applicable never counts as a pass (CS-05).
- **Honest about unsettled standards:** `llms.txt` is scored at low weight and labelled a proposed convention (D-04);
  the AI crawler list stays empty until verified (D-10).
- **Abuse limits** chosen by Shane: 5 new scans per visitor address an hour and 60 in total; reports emptied after 90
  days (D-127, PRD-03).
- **Merge and deploy are separate:** Render auto-deploy is off, so Shane deploys by hand (D-148, `render.yaml`).

## Measured, and not verified

Measured in the repo:

- Crawlspace's own live page: **100 / 100** on 2026-12-07, scanned by the command-line tool against
  `https://crawlspace.onrender.com/agent-readiness` at commit 046ff9c; six checks did not apply (`docs/DEMO.md`,
  `NEXT.md`).
- Shane's other sites, scanned from his machine on 2026-12-05: labintelligence.co 100, assess. 70.7, tools. 64.9,
  eventoolkit. 34.1 (D-166). Eventoolkit is the public example report.
- Test suite on the latest build run: 891 unit tests in 48 files, 50 browser tests, 6 base-path browser tests, all
  passing in the cloud sandbox (`NEXT.md`, PRD-08 section).

**Not verified:** visitor numbers, leads collected and conversion (no figure exists in the repo); the Render bill
(D-85 says it was never read); whether `ANTHROPIC_API_KEY` is unset on Render ("Imported from chat", Unverified);
which commit Render serves today (`docs/DEMO.md`); the impostor check against a live answer engine (D-179); the live
UI flow end to end in a recorded run (`docs/DEMO.md` marks stops 2–5 "not yet clicked through by the owner", though
Shane reported a passing live smoke test on 2026-11-20, `docs/RELEASE_NOTES.md`).

## Status

Live at https://assess.labintelligence.co/agent-readiness through the Cloudflare Worker `crawlspace-proxy`, and
directly at https://crawlspace.onrender.com (D-147, `README.md`). Render auto-deploy is off; merging does not deploy
(D-148). Last recorded deploy: 046ff9c (`NEXT.md`, 2026-12-07). PRD-08 (PR #33, merged 2026-12-12) is **not deployed**.
The operator page is off on the live site (`CRAWLSPACE_OPERATOR_PASSWORD` unset).

## What's next

From `NEXT.md` (PRD-08 section), all Shane's: edit the impostor-check wording (`src/lib/report/words.ts`); try one
live check on his Mac with a Perplexity key; read the answer engines' terms on storing answers; get a legal read of the
wording; deploy by hand. Still open from earlier: set `CRAWLSPACE_TRUSTED_PROXY_HOPS` on Render so limits apply per
visitor (`docs/prds/README.md`, PRD-03 row); read the Render bill into `docs/RELEASE_NOTES.md` (D-85). No next build
item is queued.

Technical detail: `docs/WRITEUP.md`.
