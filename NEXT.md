# Crawlspace — next

## A2 scores search and user-triggered agents only: rubric v3 (chat, 2026-12-30, branch `rules/a2-score-search-and-user-agents`)

- **Why:** Shane's answer in chat (D-234): blocking a training-only agent is a choice, not a fault. PR #42 (the agent list) is
  merged.
- **Built (D-235):** 7 of the 17 agents carry `informational: true` in `rules/agents.json`: `GPTBot`, `ClaudeBot`,
  `Google-Extended`, `Applebot-Extended`, `CCBot`, `Amazonbot`, `meta-externalagent`. A2 takes its status from the other 10
  and adds one unscored line when any of the 7 is blocked. `rules/weights.json` is version 3; no weight changed.
- **What it does to scores:** on the good shop fixture, blocking only `GPTBot` was 95.7 and is now 100; blocking all 10 scored
  agents was 95.7 (partial) and is now 91.3 (fail). All 12 fixtures as saved, and the saved example (42.6), score the same as
  after PR #42.
- **Not changed:** any weight, any `expected.json`, the synthetic agent list, other checks.
- **Gate (cloud sandbox, D-99 stub):** lint exit 0; typecheck exit 0; `npm test` 1140/1140 in 58 files; build exit 0;
  `npm run e2e` 53/53. Not run here: `npm run e2e:ownership`, `npm run e2e:base-path`, `scripts/check-migrations.sh`, the
  Docker job. CI runs them.
- **Left open:** the quoted numbers listed in the next section wait for the deploy.

**Your hand steps:** You: review and merge this PR (it changes scoring, so it waits for you). You: deploy on Render once. You:
then re-scan and update the quoted numbers, and edit the LinkedIn draft before posting it.

## A2: verified AI agent list (scheduled run, 2026-12-30, branch `rules/agents-verified-2026-12-30`, cut from main 0a82c9f)

- **Built:** `rules/agents.json` now has 17 agents, so check A2 scores on real sites. All 13 pending tokens were read on
  their operator's own page, plus 4 siblings from the Amazon and Meta pages that those pages tie to AI (D-230, D-231).
  Tests of the shipped list. Docs that said "Not applicable on every real site" updated. A "How to re-verify the agent
  list" section in `docs/DEPLOY.md`.
- **Not changed:** scoring code, weights, rubric version, any `expected.json`, the synthetic agent list.
- **Decided:** D-230 to D-233. Three tests that asserted the old empty-list result were updated (D-232).
- **What it does to scores:** a site that blocks none of the 17 now gets A2's 3 points, so its score goes up unless it was
  already 100. Same snapshots, empty list and then shipped list: the saved example 34.1 to 42.6; the walled demo shop,
  crawled locally, 65.1 to 68.1. A site that blocks some gets half, and one that blocks all gets none.
- **Answered by Shane in chat (D-234):** the A2 fix text is reworded in this PR; training-only agents stop counting in a
  separate PR with a new rubric version; the quoted numbers wait for the deploy.
- **Left open:**
  1. Quoted numbers from when A2 was N/A, not edited: `docs/DEMO.md` stop 4 (100, "Six do not" apply, now five) and stop
     3 (65.1), `docs/BRIEF.md` (six checks; 34.1, 70.7, 64.9), `examples/README.md` (34.1, A 83.3), and the
     `docs/LINKEDIN_DRAFTS.md` paragraph that says the check is switched off.
- **Not verified:** the pages were read through a tool that may serve stored copies (dates in D-230). No real site was
  scanned. The 70.7 and 64.9 sites have no saved scan, so their new scores are unknown.
- **Gate (cloud sandbox, D-99 stub):** `npm ci` exit 0; lint exit 0; typecheck exit 0; `npm test` 1137/1137 in 58 files
  (1118 on main); build exit 0; `npm run e2e` 53/53; `npm run e2e:ownership` 7/7; base-path build exit 0;
  `npm run e2e:base-path` 7/7. `scripts/check-migrations.sh` and the Docker job were not run here; CI runs both.

**Your hand steps:** You: review the scoring PR. You: deploy on Render once, after it is merged. You: then re-scan and update
the quoted numbers, and edit the LinkedIn draft before posting it.

## PRD-09 review follow-ups: second submit button and HubSpot email-only retry (chat, 2026-12-24, branch `prd-09/review-followups-2026-12-24`, cut from the merged PR #37 head eefbeaf)

- **Why:** Shane answered the five-lens review's decisions in chat (D-229): merge #37 now (done by the chat session,
  main 73daa81), yes to a second submit button, yes to an email-only retry, no to carrying answers through the no-JS
  refusal, the rest as recommended.
- **Built, both only reachable with `CRAWLSPACE_OWNERSHIP_ENABLED=1` (still unset):**
  - A second submit button after question 10, named "Scan with my answers" (DRAFT), inside the block that shows only
    when the box is ticked.
  - When HubSpot answers 4xx to a submission that carried the six `crawlspace_*` fields, the email is sent once more
    on its own. No retry on a timeout, a network failure, a 5xx, or a scan without answers.
- **Not changed:** scoring, weights, bands, questions, stored shape, the flag default, limits, `render.yaml`, the
  `Dockerfile`, the schema, dependencies. No test deleted, skipped or weakened. No HubSpot or model call.
- **Gate (cloud sandbox, D-99 stub):** lint exit 0; typecheck exit 0; `npm test` 1118/1118 in 58 files; build exit 0;
  `npm run e2e` 53/53; `npm run e2e:ownership` 7/7 (1 new); base-path build exit 0; `npm run e2e:base-path` 7/7. The
  e2e suites ran before the last commit, which only moved how the 4xx is read (`refusedStatus`); the unit suite, lint
  and typecheck ran after it. A first unit run failed 1 of 1118 (`tests/server/hubspot.test.ts`: the retry had added a
  field to the failed result); the result shape was put back and the test was not touched. CI is in the PR.
- **Not verified:** what HubSpot actually answers when a field is not on the form (no HubSpot call was made); the
  second button on a real phone.

**Your hand steps:** You: merge the follow-up PR (production repo, it waits for you). You: before the flag goes on,
edit the DRAFT copy including "Scan with my answers", and create the six HubSpot properties.

## PR #37 merged (chat session, 2026-12-24)

- **Merged at Shane's request in chat:** PR #37 (PRD-09 ownership questionnaire), after main (with #40 and #39) was
  merged into its branch. The questionnaire stays off: `CRAWLSPACE_OWNERSHIP_ENABLED` is unset.
- **Renumbered:** this PR's review rows D-212 and D-213 are now D-227 and D-228, because main had taken D-212 to
  D-226. D-200 to D-211 are unchanged.
- **Still open, all Shane's:** the 11 decisions in PRD-09 section 14, every piece of DRAFT wording, the six HubSpot
  properties, and a legal read of the consent wording, all before the flag goes on.
- **Not deployed.**

## Merge of #40 and #39 (chat session, 2026-12-24)

- **Merged at Shane's request in chat:** PR #40 (service-business checks, rows renumbered to D-220 to D-225 first) and
  then PR #39 (audit report), after main was merged into #39's branch.
- **Fixed in that merge (D-226):** the audit had no plan group for B3, C5, E5 and E6 and refused a saved scan whose site
  type came from wording. Both fixed; the offer doc and two audit sentences now cover service sites and 22 checks.
- **Not merged:** PR #37 (PRD-09 ownership questionnaire). It is a draft marked "do not merge until Shane reviews", with
  11 decisions and draft wording open. It keeps D-200 to D-211.
- **Not deployed.** The live tool has neither change until Shane deploys by hand.
- **Still unverified:** the service-site detection rule and `npm run audit:batch` have not been run on a real site.

**Your hand steps:** deploy from Render when ready; run `npm run audit:batch` once on a site you own and read the PDF;
review PR #37.

## Client audit report, batch command and re-scan comparison (chat-started run, 2026-12-24, branch `feat/audit-report-2026-12-24`, cut from main 123548e)

- **Built:**
  - `src/lib/audit/`: the client audit PDF (summary, what changed, ranked findings with evidence, fix plan in quick wins
    and larger work, every check, method and limits) and the comparison of two scans. It shares the drawing code of
    `src/lib/report/pdf.ts`; the free PDF is byte-for-byte the same for all 10 fixtures.
  - `npm run audit:batch -- <file> [--previous <run folder>] [--out <folder>]` (`src/server/audit-batch.ts`): one PDF and one
    `scan.json` per site, one `summary.csv`, in `audits/` (gitignored). `npm run audit:report -- <scan.json>` draws a PDF
    again or compares two saved scans.
  - `docs/AUDIT-OFFER.md`: the offer draft, with 11 open decisions. No prices.
  - `src/server/csv.ts`: a negative number is no longer written as text (`-4.5`, not `'-4.5`). Text cells are guarded as before.
- **Decided:** D-212 to D-219 (Claude's calls; each is Shane's to change). D-200 to D-211 are taken by open PR #37.
- **Left open:** check A2 is "Not applicable" on every real site, because `rules/agents.json` is empty (D-10): settle it
  before selling an audit. Prices, vertical, target list and use of the free scan in outreach are in the offer draft.
- **Not done:** no real site was scanned. The batch ran against the local fixture server (in tests) and, from the command
  line, only against addresses the guard refuses. No live model call. No independent review of this diff.
- **Gate (cloud sandbox):** `npm ci` exit 0 (Prisma schema-engine stub, D-99); lint 0 errors; typecheck 0 errors;
  `npm test` 982/982 in 52 files (915 in 50 on main); `npm run build` exit 0; `npm run e2e` 50/50; base-path build exit 0 and
  `npm run e2e:base-path` 7/7. The default e2e ran before the one-line `csv.ts` change; everything else ran after it.
  `scripts/check-migrations.sh` and the Docker job were not run here (D-26, D-71; no schema change); CI runs both.

**Your hand steps:** (1) run `npm run audit:batch` on one site you own and read the PDF from start to end; (2) edit the
wording (`src/lib/audit/words.ts`) and the quick/larger table (`src/lib/audit/effort.ts`); (3) answer the decisions in
`docs/AUDIT-OFFER.md`, and move that file out of this public repo if you do not want it public; (4) merge the PR (production
repo: this run did not). Nothing to deploy: the web app does not use any of this. PR #37 also edits `NEXT.md`,
`docs/DECISIONS.md`, `README.md`, `package.json` and `pdf.ts`, so whichever merges second needs a small conflict fix.
**Next item:** verify the AI agent list for A2 (D-10).
## Service-business checks (chat-started run, 2026-12-24, branch `feat/service-business-checks-2026-12-24`)

- **Why:** Shane, in chat on 2026-12-24: add service checks before the first scans of local service sites (D-220).
- **Built:** a new detected site type, `service` (HVAC, plumbing, electrical, garage door and similar), and four checks
  scored only there: **B3** service area and hours in text (weight 2), **C5** local business data (4), **E5** phone link
  (3), **E6** service request form (3). Rules table in `docs/PRD.md` section 3. Each has a standard fix, so no model is
  needed. For a service site the crawler also reads the one page the home page links for requests (D-224). Two invented
  fixture sites: `good-service` (100) and `poor-service` (52.1).
- **Other sites:** scores do not change. The 10 older `expected.json` files are untouched and pass. Scored with the old
  and the new code, those 10 fixtures and the saved eventoolkit example gave the same score, categories, site type and
  evidence. Their reports do get four more N/A rows in "Every check" (22 rows, was 18).
- **Decided:** D-220 (Shane: do it), D-221 (what counts as a service business), D-222 (weights, rubric version 2),
  D-223 (C4 accepts trade types on service sites), D-224 (reading the request page), D-225 (sources). D-221 to D-225 are
  Claude's calls. **Renumbered 2026-12-24 before merge (were D-200 to D-205):** open PR #37 holds D-200 to D-211 and
  the audit-report PR #39 holds D-212 to D-219, so these rows took D-220 to D-225. Content unchanged.
- **Gate (cloud sandbox):** `npm ci` exit 0 (with the D-99 Prisma stub; without it, exit 1, binaries.prisma.sh is
  refused); lint 0 errors; typecheck 0 errors; `npm test` 976/976 in 52 files (915 in 50 before); `npm run build` exit 0;
  `npm run e2e` 51/51; base-path build exit 0 and `npm run e2e:base-path` 7/7. Not run here: `scripts/check-migrations.sh`
  and the Docker job (D-26, D-71; no schema change); CI decides them.
- **Existing tests edited:** the list of site types (`tests/fixtures.test.ts`), the list of rendered-view checks
  (`tests/crawl/render-failure.test.ts`), and the row count 18 to 22 (`e2e/scan.spec.ts`, `e2e/phase4.spec.ts`). None
  pins a score. No test was removed or skipped.
- **Left open:** the detection rule has not been tried on any real site; expect some misses in the first scans (D-221
  lists them). The schema.org pages for LocalBusiness and HomeAndConstructionBusiness could not be opened (D-225).

**Your hand steps:** (1) read and edit the **proposed wording**: the B3, C5, E5 and E6 entries in
`src/lib/fixlist/templates.ts`, the titles and evidence sentences in `src/lib/checks/{b3,c5,e5,e6}-*.ts`,
`SERVICE_NA_DETAIL` in `src/lib/service.ts`, and "Local service business" and "our best guess from the wording on the home
page" in `src/lib/report/words.ts`; (2) look over the trade words in `rules/service-business.json` and the four weights;
(3) merge the pull request (production repo, it waits for you) and deploy by hand; (4) check the site type on each of the
first 10 scans before sending a score to anyone.
**Next item:** none queued.
## 2026-12-24 (scheduled run): independent five-lens review of PR #37, PRD-09 (branch `prd-09/ownership-questionnaire`)

- **Verdict: ready for Shane to merge with the flag off.** Not merged and not marked ready: the PR carries Shane's
  hold (D-228). Nothing deployed. Report: `docs/reviews/PRD-09-REVIEW-2026-12-24.md`.
- **Reviewed:** head 4b4ea4d (the preflight head, not moved) against main 123548e, through five lenses: correctness,
  flag-off safety, security and privacy, product and UX, accessibility.
- **Found:** 0 MUST-FIX, 7 SHOULD-FIX, 11 NOTE. **Fixed here (3 SHOULD-FIX), each in its own commit with a test:**
  - B-1 `dc876c3`: `tests/server/ownership-route.test.ts` pins `POST /api/scans` with the flag off (fields never
    read, no `ownership` key stored) and on.
  - C-1 `9bed76a`, `cb24394`: the no-JS refusal page comes back with the box ticked and the questions shown.
  - E-1 `eb15d71`: the questionnaire's radios are `required` (the form stays `noValidate`).
- **Flag-off proof:** 17 surfaces (form, gate, report markup, PDF text, stored row, public JSON, HubSpot body)
  rendered on main and on the branch were identical, byte for byte. Three scoring cases hand-checked (all weakest, all
  strongest, mixed) and matched the code.
- **Decided:** D-227 (ranking, what was fixed and left), D-228 (run setup; no merge).
- **Left open, each needs Shane (review section 3):** a second submit button after question 10; an email-only retry if
  HubSpot refuses the extra fields; the address and answers lost on Back and on the no-JS refusal; the section heading
  and the no-score sentences. PRD-09 section 14, decisions 1 to 6, still stand.
- **Not changed:** scoring, weights, bands, questions, stored shape, flag default, limits, `render.yaml`, the
  `Dockerfile`, the schema, dependencies. No test deleted, skipped or weakened. No HubSpot or model call.
- **Gate (cloud sandbox, D-99 stub):** `npm ci` exit 0; lint exit 0; typecheck exit 0; `npm test` 982/982 in 54 files
  (978/978 in 53 on 4b4ea4d first); build exit 0; `npm run e2e` 52/52; `npm run e2e:ownership` 6/6; base-path build
  exit 0; `npm run e2e:base-path` 7/7. `scripts/check-migrations.sh` and the Docker image were not run here (D-26,
  D-71): CI decides them; its result is in the PR comment.
- **Not verified:** whether HubSpot accepts fields that are not on the form; a real phone; a real screen reader; the
  flag-on flow under a base path in a browser test (checked by hand with `curl` only); legal read of the wording.

**Your hand steps:** You: read `docs/reviews/PRD-09-REVIEW-2026-12-24.md` section 3 and answer its decisions. You:
merge PR #37 (the flag stays off, so a deploy changes nothing visible). You: to turn it on later, edit the DRAFT copy,
create the six `crawlspace_*` contact properties in HubSpot and add them to the form, set
`CRAWLSPACE_OWNERSHIP_ENABLED=1` in Render's Environment tab, then Manual Deploy → Deploy latest commit, and run one
answered scan on the live site.

## PRD-09 written and built behind a flag: ownership questionnaire (scheduled run, 2026-12-15, branch `prd-09/ownership-questionnaire`)

- **Hold: production repo. The draft PR waits for Shane; this run did not merge, and the nightly merge loop should
  leave it.** Nothing deployed. `render.yaml`, the `Dockerfile`, the Prisma schema and dependencies are unchanged; no
  migration.
- **Written:** `docs/prds/PRD-09-ownership-questionnaire.md` (questions, exact scoring, 8 worked examples computed by
  the code, the 60/40 combined band, DRAFT copy, gate, HubSpot fields by id, privacy and retention, non-goals,
  acceptance, 11 decisions for Shane with defaults).
- **Built, all behind `CRAWLSPACE_OWNERSHIP_ENABLED` (unset = off = production unchanged):** pure scoring in
  `src/lib/ownership/` (10 behaviour questions, integer tenths, half-up); an unticked opt-in on the scan form that
  reveals the questions (works without JavaScript); answers stored in the report's crawl JSON under `ownership`;
  the combined band shown free after the score card; every answer with the option one step up in the PDF behind the
  existing gate; six `crawlspace_*` HubSpot fields appended only with HubSpot on, the consent tick, the flag and answers
  (mocked in tests; no HubSpot call). The /100 score, checks, weights, grades and every `expected.json` are unchanged.
- **Worked examples:** 8 of 8 match (W1 to W8, every column pinned in `tests/unit/ownership-score.test.ts`).
- **Decided:** D-200 to D-209 (build calls), D-210 (Shane's Oct 27 / Nov 21 choices as relayed by the prompt,
  unverified in this repo), D-211 (review). Each is Shane's to change.
- **Review:** five fresh lens agents, then the product-owner ranking: 4 MUST-FIX, all fixed (HubSpot consent label now
  names the answers; the form hint no longer says "stored with this scan only"; a server test that compared measured
  TTFB text now compares ids, statuses and weights; the incomplete-questionnaire error is named, shown above the
  questions and focuses the first gap). Security lens: no must-fix. Rest listed in D-211 and the PR.
- **Gate before (main 2eb36f8, cloud sandbox, D-99 stub):** `npm ci` 0; lint 0; typecheck 0; `npm test` 915/915 in 50
  files; build 0; `npm run e2e` 50/50; base-path build 0; `npm run e2e:base-path` 7/7.
- **Gate after (this branch):** lint 0; typecheck 0; `npm test` 978/978 in 53 files (63 new, all failing on main: the
  modules do not exist there); build 0; `npm run e2e` 52/52 (2 new, flag off); `npm run e2e:ownership` 5/5 (new, flag
  on); base-path build 0; `npm run e2e:base-path` 7/7. The first default e2e run failed 1 (`phase4.spec.ts:122`, 3
  goodshop rows instead of 2) because the new flag-off spec scanned the same address; the new spec now scans
  `crawlspace.test` and the existing test was not touched. `scripts/check-migrations.sh` and the Docker job were not
  run here (no schema change; D-26, D-71): CI decides them.
- **Not verified:** whether HubSpot accepts fields that are not on the form; how the questionnaire reads on a real
  phone; screen-reader behaviour beyond axe.

- **2026-12-23, after the nightly merge loop reported a conflict (main 7 commits ahead):** main was merged into this
  branch (no rebase, no force-push). Main's PR #34 had taken D-198 and D-199, so this PRD's rows moved to **D-200 to
  D-211** (same content, every reference shifted by two). Main's changes were docs only, so no code changed; conflicts
  in `NEXT.md`, `docs/DECISIONS.md` and `docs/prds/README.md` kept both sides.

**Your hand steps:** (1) read PRD-09 and the PR; edit the DRAFT copy (`OWNERSHIP_FORM_TEXT`, `OWNERSHIP_TEXT`,
`PDF_CONSENT_LABEL_OWNERSHIP` in `src/lib/report/words.ts`; the questions in `src/lib/ownership/questionnaire.ts`);
(2) answer PRD-09 section 14, starting with the band names and floors; (3) if HubSpot will carry answers, create the six
contact properties and add them to the form first; (4) merge the PR yourself; (5) deploy by hand; set
`CRAWLSPACE_OWNERSHIP_ENABLED=1` on Render only after (1) to (3). Unset, a deploy changes nothing visible.

## 2026-12-12 (scheduled run): project write-up (branch `docs/writeup-2026-12-11`, cut from main 575505b)

- **Built (docs only):** `docs/BRIEF.md` ("Crawlspace in Brief", opens with the At a glance block) and
  `docs/WRITEUP.md` (technical write-up). Every claim cites a D-row, PR or file; missing facts say "not verified".
- **Decided:** D-198 (file names and format, because the countersign and speed-to-lead reference repos were not
  attached to this run: 403); D-199 (draft PR, not merged, although D-148 would allow it; model-fit check not asked).
- **Left open:** whether the format matches countersign PR #16; week-three return is "not designed for, not verified";
  visitor and lead numbers do not exist in the repo.
- **Gate:** no markdown lint script exists (`package.json`); `git diff --stat origin/main` shows only `docs/*.md` and
  `NEXT.md`; `tests/unit/docs-links.test.ts` covers only `docs/DEMO.md`, which is unchanged. CI: pending at push;
  the result is in the PR body.

**Your hand steps:** read `docs/BRIEF.md` and `docs/WRITEUP.md`; rename them if countersign's names differ (D-198);
merge the PR (production repo). D-198/D-199 were D-189/D-190 on this branch, renumbered at merge because main had taken those numbers. Nothing to deploy.

## PR #35 merged and deployed (chat session, 2026-12-14, branch `docs/deploy-2026-12-14`)

- **Merged:** PR #35 (PRD-08 post-merge review fixes) into `main` as merge commit 2eb36f8, at Shane's request in chat.
  Its head was 05887ed, with `check` and `docker` both passing.
- **Deployed:** by Shane, by hand, from the Render dashboard (Manual Deploy → Deploy latest commit), so `main` at
  2eb36f8. No setting, environment variable or secret was changed. No engine key is on Render (D-174).
- **Checked by Shane on the live site:** `https://assess.labintelligence.co/agent-readiness/api/health` answers
  `{"status":"ok"}`; a scan from the public home page ran and its report opened.
- **Not verified:** that the scan form shows no "Also check what AI assistants cite for my brand" box. With no engine
  configured it should be hidden (D-190), but nobody reported looking. The rest of PRD-08's hand steps still stand:
  the proposed wording in `src/lib/report/words.ts`, a legal read of it, and the vendors' terms before any live run.
- Docs only: this entry. No code changed.

**Your hand steps:** You: look at the live scan form once and confirm the brand-check box is not there. You: merge
this pull request.
**Next item:** none queued.

## PRD-08 post-merge review and fixes (scheduled run, 2026-12-12, branch `fix/prd-08-review-2026-12-12`)

- **Why:** PR #33 was merged by the overnight run on green CI with no independent review. This run reviewed it with
  five fresh lens agents (correctness, security, honesty and legal wording, data and privacy, product and
  accessibility) and a product-owner pass. Report: `docs/reviews/prd-08-postmerge-2026-12-12.md`.
- **Verdict on `main` 575505b: do not deploy as is.** The form offers the check to everyone, production has no engine
  (D-174), so a ticked scan only answers "not available", and ticking the box skipped the 10-minute same-address
  window (D-129).
- **Found:** 8 MUST-FIX, 20 SHOULD-FIX, 11 NICE. **Fixed here:** all 8 MUST-FIX and 9 SHOULD-FIX.
  - MF-1 the same-brand cache could hand one brand's or one site's answers to another (D-189).
  - MF-2 the box is offered only when an engine is configured; MF-3 the same-address window holds when none is (D-190).
  - MF-4 the public JSON key is `citedSites` and the section's markup says `cited-`, not "impostor" (D-194).
  - MF-5 a run with no answers or no sources no longer reads as a clean result; MF-6 the false "already checks
    sameAs" sentence is corrected (D-193).
  - MF-7 a generic title ("Home | …") is not used as the brand (D-191); MF-8 the entered address's domain is owned
    when the home page redirects to another domain (D-189).
  - Cheap ones: shared-hosting pages named as pages (D-192); only http(s) URLs have a host; trailing dots; invisible
    characters removed from the brand; a partly failed panel is not cached; a rerun does not carry answers past 90
    days; the `:has` fallback; long-text wrapping; tests for retention, score equality and verdict words.
- **Decided:** D-189 to D-195 (Claude's calls; each is Shane's to change).
- **2026-12-14, after the overnight pre-merge review of PR #35 (verdict PASS, 3 should-fix):** MF-7 tightened, so
  "Home | Homebase" on `homebase.example` gives "Homebase", not "Home" (D-191 amended; 3 new assertions). Left for
  Shane: whether the cache key's narrower scope (site + brand, D-189) is what he wants against D-175's "same-brand"
  cache; an e2e case for the form with no engine (the harness always injects one, so only a unit test covers it).
- **2026-12-14, chat session, all three should-fixes closed:** (1) as above; (2) Shane kept the site + brand cache key
  (D-196), no code change; (3) the base-path e2e suite now runs with no answer engine, as production does, and a new
  test checks the home and example pages offer no opt-in, with and without JavaScript (D-197). Local:
  `npm ci` exit 0 (D-99 stub); lint 0 errors; typecheck 0 errors; `npm test` 915/915 in 50 files; base-path build
  exit 0; `npm run e2e:base-path` 7/7. The new test was also run with an engine injected and failed as expected
  (expected 0 opt-ins, got 1). The default `npm run e2e` was not run locally (the harness's default path is
  unchanged); CI runs it.
- **Not changed:** scoring, checks, weights, bands, every `expected.json`, `render.yaml`, the `Dockerfile`, the
  schema, dependencies. No test deleted, skipped or weakened (existing tests were edited only to follow the renamed
  public key and test ids). No live engine call.
- **Gate (cloud sandbox):** `npm ci` exit 0 (Prisma schema-engine stub, D-99); lint 0 errors; typecheck 0 errors;
  `npm test` 915/915 in 50 files (24 new; 21 of them fail on 575505b); `npm run build` exit 0; `npm run e2e` 50/50;
  base-path build exit 0 and `npm run e2e:base-path` 6/6. The default e2e run was made before one last move of
  `brandCheckAvailable()` from `scan-service.ts` to `answer-engines.ts` (a unit test forbids the example page from
  importing `scan-service`); lint, typecheck, `npm test` and the base-path e2e ran after it, and CI runs the default
  e2e on the pushed head. A first base-path run without the base-path build failed 5 of 6 (operator error, not a
  product failure). `scripts/check-migrations.sh` and the Docker job were not run here (no schema change; D-26,
  D-71); CI is the gate for those.
- **Left open (review section 4), each needs Shane:** the wording proposals (review section 6, none applied); a daily
  or monthly ceiling on engine calls before any key is set; the classifier's rules for subdomain-style and IDN
  look-alikes and the edit-distance numbers (D-180); field-error UX; a shared host becoming "owned"; a budget for the
  check inside the scan queue; the live adapter's unverified shape; what a brand name may contain; the PDF pointer;
  the `impostor` form field name; disclosure of what is stored and shown.

**Your hand steps:** (1) read the review and the draft PR, and merge it if you agree (production repo: this run did
not merge); (2) edit the wording (`src/lib/report/words.ts`, proposals in review section 6) and get the legal read;
(3) the Mac-only live run and the vendor-terms read from the entry below still stand; (4) deploy by hand only after
the merge. With no key on Render the box is not shown, so a deploy changes nothing visible until a key exists.
**Next item:** none queued.

## PRD-08 built: impostor check (scheduled overnight run, 2026-12-12, branch `prd-08/impostor-check`)

- **Built:** an unticked opt-in on the scan form, "Also check what AI assistants cite for my brand", with an optional
  brand name and up to 5 extra domains. Unticked, the scan is exactly as before. Ticked, the scan asks each configured
  answer engine the 8 questions in `rules/impostor-prompts.json` about the brand and stores the raw answers and cited
  URLs with the report. A pure classifier sorts each cited host into owned, look-alike or other (`src/lib/impostor/`).
  The report gets a section after the PDF panel: brand and domains used, what was asked, how many cited sites are not
  on the list and resemble the brand, the first one with its evidence, a caveat, and what to do. The PDF, behind the
  existing gate, lists every flagged site and the full question-by-question log. No score, weight, band, check or
  `expected.json` changed (D-174 2a).
- **Engines:** recorded answers for tests and e2e (`fixtures/impostor/`, invented brand Brindlewood). One live adapter,
  Perplexity's Agent API, used only when `PERPLEXITY_API_KEY` is set and never called in this run. OpenAI and Gemini
  were left out (D-179). With no key the section says the check is not available.
- **Limits (D-175):** 5 checks per visitor per hour, 50 in total, a 24-hour same-brand cache, separate from the scan
  and PDF counters. The operator's rerun re-classifies the stored answers and asks no engine.
- **New dependency:** `tldts` 7.6.0 for the public suffix list (D-178).
- **Decided:** D-176 to D-188 (Claude's calls; each is Shane's to change).
- **Gate (cloud sandbox, final tree):** `npm ci` exit 0 (with the Prisma schema-engine stub, D-99); lint 0 errors;
  typecheck 0 errors; `npm test` 891/891 in 48 files (37 new); `npm run build` exit 0; `npm run e2e` 50/50 (5 new);
  base-path build exit 0 and `npm run e2e:base-path` 6/6. `scripts/check-migrations.sh` and the Docker job were not
  run here (no schema change; D-26, D-71); CI is the gate for those.
- **Left open:** the wording (proposed, in `src/lib/report/words.ts`: `IMPOSTOR_FORM_TEXT`, `IMPOSTOR_TEXT`); a
  live run; the vendors' terms on storing and showing answers; whether OpenAI or Gemini adapters are wanted (D-179);
  the classifier guard numbers (D-180).

**Your hand steps:** (1) read and edit the wording in `src/lib/report/words.ts`; (2) on your Mac only, set
`PERPLEXITY_API_KEY`, run one scan with the box ticked, and check the section and the PDF (the adapter's response
shape is from Perplexity's docs, not from a live call); (3) read Perplexity's terms (and OpenAI's and Google's if you
want those adapters) on storing and showing answers; (4) get a legal read of the wording before deploy (PRD-08
section 8); (5) deploy by hand. No key goes on Render (D-174).
**Next item:** none queued.

## PRD-08 written: impostor check (chat session, 2026-12-09, branch `docs/prd-08-impostor-check`)

- Shane asked whether AI assistants citing impostor sites (Scrunch webinar: about 17% of Fortune 500 companies, vendor
  source) is a tool opportunity. His calls (D-173): regional and mid-market brands first, built as a lead-gen add-on to
  Crawlspace. PRD-08 written, Proposed. The number PRD-05 was taken, so this is PRD-08.
- Docs only: PRD-08, D-173, PRD index row, this entry. No code, no gate run beyond CI. PR waits for Shane.

- Shane answered section 7 questions 1 to 4 (D-174): recorded answers, live only on his Mac; separate section, score
  unchanged; opt-in box; DNS sweep later. Question 5 (D-175, 2026-12-11): 8 prompts, the PDF gate's caps, a 24-hour
  cache. PRD-08 is ready to build.

**Your hand steps:** merge the PR.
**Next item:** build PRD-08 (model pick at that point).

## Live score 100 written into DEMO stop 4 (local session, 2026-12-07, branch `docs/demo-stop4-live-100`)

- Shane merged #29 and #30 and deployed 046ff9c. Live check: `crawlspace.onrender.com/robots.txt` answers 308 to
  `/agent-readiness/robots.txt`, which serves the rules and the Sitemap line.
- The CLI on main scanned `https://crawlspace.onrender.com/agent-readiness`: **100 / 100**, every category 100, no check
  below pass. Six do not apply: A2 (no verified AI-agent list) and C2, C3, E1, E3, E4 (site type `other`).
  DEMO.md stop 4 now says 100 and concedes those six, plus the fact that the root robots.txt is a redirect.
- Docs only. Gate: docs-links test 5/5. PR waits for Shane. Nothing deployed.

**Your hand steps:** merge the PR; optionally run the same scan in the live UI and confirm 100, and try one UI scan of a
normal site (PRD-07's first production run).
**Next item:** none queued.

## Host-root robots.txt for A1 (local session, 2026-12-07, branch `fix/root-robots`, stacked on #29)

- D-172: with a base path, `/robots.txt` at the host root now 308-redirects to `<base path>/robots.txt`
  (`next.config.ts` `redirects()`; Next refuses an internal rewrite outside the base path). No base path = no change.
- **Gate (local):** lint 0, typecheck 0, base-path build + e2e 6/6 (new assertions for the 308 and its text). Default
  e2e and unit tests are left to CI (only the config and one spec changed).
- The D-171 deploy also put PRD-07 (#26) live for the first time; it had only run locally before.
- PR waits for Shane. Not deployed.

**Your hand steps:** merge #29 then this PR; deploy by hand; rescan `https://crawlspace.onrender.com/agent-readiness`
(expect A1 pass, about 100). Also try one live UI scan of a normal site and one of a site under a path (PRD-07's
first production run).
**Next item:** write the new score into DEMO stop 4 (docs only, Sonnet).

## Deployed D-170; live score 95.1 written into DEMO stop 4 (local session, 2026-12-07, branch `docs/demo-stop4-95`)

- Shane chose a one-time exception (D-171): Claude clicked Manual Deploy → latest commit (b07d1c5, PR #28) in Shane's
  Render dashboard. Nothing else touched. The live page served JSON-LD about 90 s later.
- The CLI on main scanned `https://crawlspace.onrender.com/agent-readiness`: **95.1 / 100** (A 83.3, all others 100).
  Only A1 is partial (no robots.txt at the host root). DEMO.md stop 4 now says 95.1.
- Docs only. PR waits for Shane.

**Your hand steps:** merge the PR; optionally run the same scan in the live UI and confirm 95.1.
**Next item:** none queued. A1 needs a robots.txt at the Render host root, which the app does not own under the base path.

## Own metadata: JSON-LD + OpenGraph (local session, 2026-12-05, branch `feat/self-metadata`)

- Shane chose to lift Crawlspace's own score (D-170). Organization JSON-LD on every page (root layout); OpenGraph on
  the home page, with og:url and og:image (`/og.png`, drawn by `next/og`) only when `CRAWLSPACE_PUBLIC_ORIGIN` is set.
  The tag wording is a proposal in `src/lib/dogfood.ts`. No check or weight changed, no migration, no new dependency.
- New e2e test runs the real C1, C4 and D2 checks on the app's own home page HTML: all pass.
- **Gate (local):** lint 0, typecheck 0, unit 839 passed + 1 skipped (840), e2e `dogfood.spec.ts` 4/4 on a fresh
  build. Full e2e and base-path are left to CI. The og.png image was not checked by eye.
- PR waits for Shane. Nothing deployed. PR #27 (DEMO stop 4 at 75.6) is still open. Once this deploys, the live score
  should rise (C1, C4, D2 pass; A1 stays partial, since there is no robots.txt at the Render host root). Rescan and
  update stop 4 then.

**Your hand steps:** merge #27 and this PR; deploy by hand; rescan `https://crawlspace.onrender.com/agent-readiness`.
**Next item:** write the new live score into `docs/DEMO.md` stop 4 (docs only, Haiku or Sonnet).

## Crawlspace's own score written into DEMO stop 4 (local session, 2026-12-05, branch `docs/demo-stop4-live-score`)

- PR #26 (PRD-07) was merged. The CLI on main (47fd995) scanned the live `https://crawlspace.onrender.com/agent-readiness`:
  **75.6 / 100** (A 83.3, B 100, C 0, D 33.3, E 100, F 100). Not passing: A1 partial (no robots.txt at the host root), C1
  and C4 fail (no JSON-LD or Organization data), D2 fails (no OpenGraph). DEMO.md stop 4 now gives the score and the
  caveats to concede.
- Docs only. Gate: docs-links test 5/5. PR waits for Shane. Nothing deployed.

**Your hand steps:** merge the PR; deploy PRD-07 by hand; run the same scan in the live UI and confirm 75.6.
**Possible next item (not decided):** add JSON-LD Organization data and OpenGraph tags to the app. That would lift its own
score (C1, C4, D2); it needs a PRD or a decision row first.

## PRD-07 built: path-scoped scans (local session, 2026-12-05, branch `docs/prd-07-path-scoped-scans`, PR #26)

- **Built** to D-168: a root that answers 404/410 with a non-`/` entered path makes that path (query dropped) the home
  page; scope = final path plus trailing slash, same-host redirects only; sitemap = robots.txt pointer, then
  `<scope>sitemap.xml`, then `/sitemap.xml`; llms.txt = scope, then root; links, sitemap URLs and the cart only from
  inside the scope. A 200 or 5xx root behaves exactly as before. Build choices: D-169 (a failed or off-host path stops
  with the root's message as before; an out-of-scope cart is skipped; optional `url` on manifest resources).
- Snapshot `scope` (default `/`); report and PDF show the path-scope note in place of the deep-link note, and the h1 shows host plus scope.
  Scope stored in the crawl-summary JSON: **no migration, no new dependency**. No check, weight or band changed; no
  existing fixture or test changed. New fixture `subpath-app` (95.7; A1 partial, A3 and D1 pass from `/app/`).
- **Gate (local):** lint 0, typecheck 0, unit 836 passed + 1 skipped (837), e2e 44/44, base-path 6/6.
- PR #26 waits for Shane (local session). Nothing deployed.

**Your hand steps:** review and merge #26; deploy by hand; scan `https://crawlspace.onrender.com/agent-readiness`
and write the score into `docs/DEMO.md` stop 4 as verified live (expect A1 partial: no robots.txt at the host root).

## Deployed; PRD-07 written (local session, 2026-12-05, branch `docs/prd-07-path-scoped-scans`)

- **Shane deployed** PRD-05, PRD-06 and the eventoolkit example. Checked live (read-only): home shows "See an example
  report", `/example` 200 at 34.1, `/sitemap.xml` 200, robots.txt carries the Sitemap line, `/api/health` 200.
- **Self-scan failed:** `crawlspace.onrender.com/agent-readiness` stops with the root's 404. The scanner always starts
  at the host root (Decision 3b). Shane chose to build path-scoped scans (D-167): **PRD-07** written, Proposed.
- Docs: DEMO.md stop 4 says blocked until PRD-07; PRD-06 status updated; DEPLOY.md example folder name fixed.
- Docs only: no code, no gate run beyond CI. PR waits for Shane.

**Next item:** build PRD-07 on Opus. Shane answered section 7 (D-168: auto on root 404/410, path as entered, path
first then root for sitemap and llms.txt). After it ships and deploys: scan `https://crawlspace.onrender.com/agent-readiness` and
write the score into DEMO.md stop 4.

## Example scan saved: eventoolkit.labintelligence.co (local session, 2026-12-04/05, branch `example/labintelligence-co`)

PRD-06 hand step 2, run on Shane's machine. PR #25 waits for Shane (local, not a scheduled run). Nothing deployed.

- labintelligence.co scanned first: **100 / 100**, so `/example` showed "Nothing to fix". Shane chose to scan his
  other sites and picked **eventoolkit.labintelligence.co, 34.1 / 100** (D-166). Others: assess. 70.7, tools. 64.9,
  reserve. 21.6 (401 password wall).
- `EXAMPLE_NAME` is now `eventoolkit-labintelligence-co` (`src/server/example.ts`, its test, `examples/README.md`,
  `docs/DEMO.md` stop 3).
- **Gate:** see the PR body; production build checked for `/example` 200 with the banner and a fix list.
- PR #22 (decision import) conflicted with main after PRD-05/06; resolved by merging main (no force-push). Waits for
  Shane; CI green.

**Your hand steps:** review and merge #25 and #22; then PRD-06 steps 4 and 5 below (`CRAWLSPACE_PUBLIC_ORIGIN`,
manual deploy, Crawlspace's own live score into `docs/DEMO.md`).

## PRD-06: demo script and dogfood example (scheduled run, 2026-12-04, branch `prd-06/demo-dogfood`)

Second PR of the run, cut from main 6305762 after PRD-05 was merged (PR #23, merge commit 6305762; `check` and
`docker` green on its head 1e269d0). Whether this one was merged is in the PR. **Nothing was deployed**; no hosting
setting, environment variable or secret was touched; the model and HubSpot were never called. **No schema change, no
migration, no new dependency.** Your answers are D-159.

- **The example scan did not run.** `npm run scan labintelligence.co -- --save examples/labintelligence-co` ended
  with "refused: could not resolve labintelligence.co: getaddrinfo ENOTFOUND labintelligence.co" (the sandbox resolves
  no outside names, D-160). No example is committed; the home link, `/example`, and the sitemap and llms.txt lines
  stay hidden until `examples/labintelligence-co/snapshot.json` exists.
- **Built:** `docs/DEMO.md` in six stops (D-162); `/robots.txt`, `/sitemap.xml`, `/llms.txt` served by the app (text a
  proposal, D-163; absolute URLs need `CRAWLSPACE_PUBLIC_ORIGIN`, D-164); `/example` renders the saved scan from
  `examples/` with no database row and no email gate, says it is a saved example, and the home page links to it when it
  exists (D-161).
- **No score, status, weight or band changed**; CS-01..CS-05 untouched; no existing test changed except additions.
- **Independent review (D-165):** 2 must-fix, 5 should-fix, 8 nits; both must-fixes and the should-fixes fixed with
  tests.
- **Gate:** in the PR body (before = PRD-05's after: 788/788 unit, e2e 40/40, base-path 5/5).
- **Not verified:** anything on the live site or Render; a real example of labintelligence.co; Crawlspace's own live
  score; a real phone; a screen reader; Safari and Firefox; `scripts/check-migrations.sh` and the Docker image locally.

**Your hand steps, in order:**

1. You: read the wording list in the PR (example banner, home link, robots.txt and llms.txt text: proposals).
2. You: on your machine, `npm run scan labintelligence.co -- --save examples/labintelligence-co`, look at the
   result, commit the folder (a PR; CI must stay green).
3. You: edit `src/lib/dogfood.ts` (robots.txt rules, llms.txt wording) if you want.
4. You: on Render, set `CRAWLSPACE_PUBLIC_ORIGIN=https://assess.labintelligence.co` if you want a sitemap (D-164).
5. You: start a manual Render deploy (it also ships PRD-05), open `/agent-readiness/example`, and scan
   `crawlspace.onrender.com`; write that score into `docs/DEMO.md` as verified live (PRD-06 requirement 6).

## PRD-05: visual and accessibility polish (scheduled run, 2026-12-04, branch `prd-05/visual-a11y-polish`)

First of two PRs from the same run. **Merged** (PR #23, merge commit 6305762) under D-126 / D-148. Base `main`
28600a3 (PR #21 merged; not moved during the build). Whether it was merged is in the PR. **Nothing was deployed**;
no Render, Cloudflare or other hosting setting, environment variable or secret was touched; the model and HubSpot
were never called. **No schema change, no migration, no new dependency.** Your answers are D-149.

- **Built (all 10 requirements, D-150 to D-158):** operator tables with actions after Site, compact grades, stacked
  rows at phone and 44 px lead links; status and readiness glyphs as inline SVG; six category cards on one row from
  1200 px (the PRD said 1000; see D-158) with the name once; phone header on one 69 px row (it may wrap below about
  360 px rather than overlap); the PDF panel aligned to the top; PDF without the stray divider, bold "Fix:",
  "65.1 / 100", ink headings from the tokens; phone scan details as a column and a 760 px progress page; size,
  radius and spacing tokens as CSS variables with font sizes in rem (D-151); one live region on the progress page;
  no-JS refresh every 12 s with "Check again" (D-150, amends D-60).
- **No score, status, weight or band changed:** no check, scoring or store code touched; CS-01..CS-05 untouched.
- **Existing tests changed on purpose (2 lines):** `e2e/scan.spec.ts` readiness text no longer starts with a glyph
  character (now checks the SVG); `tests/unit/report-pdf.test.ts` expects "x / 100" instead of "x/100".
- **Independent review (D-158):** 1 must-fix (phone header overlap at 320 px), 4 should-fix, 8 nits; the must-fix
  and the 4 should-fixes fixed with tests; the rest recorded in D-158.
- **Gate before (main 28600a3):** lint 0, typecheck 0, `npm test` 766/766 (39 files), `check-migrations.sh` could not
  run (binaries.prisma.sh 403, D-99), build 0, `npm run e2e` 31/31, base-path build 0, `npm run e2e:base-path` 4/4.
- **Gate after (branch):** in the PR body (exact counts and CI per check).
- **Not verified:** the live site and Render; a real phone; a screen reader (requirement 9 was done on a browser
  test, D-154); Safari and Firefox; the browser tests against main (D-157); `scripts/check-migrations.sh` and the
  Docker image locally (CI decides).

**Your hand steps, in order:**

1. You: read "Wording for Shane to review before deploying" in the PR (two new no-JS sentences, D-150).
2. You: look at the before/after screenshots (`docs/screenshots/prd-05/`); D-151 lists every size that moved.
3. You: start a manual deploy on Render when you want it live, then open a report at phone width and on a laptop.
4. You, if you want them changed: 12 s (D-150), six columns from 1200 px (D-158), the hidden "/ Crawlspace" on
   phones (D-156).

## PRD-04: report and fix-list copy (scheduled run, 2026-11-30, branch `prd-04/report-copy`)

Second of two PRs from the same run. **PRD-03 was merged first** (PR #19, merge commit 4b49f89, `check` and `docker`
green on its head 567e60e and on main afterwards); this branch was cut from that main. Whether this PR was merged is
in the PR. **Nothing was deployed**; no hosting setting, variable or secret was touched; the model and HubSpot were
never called. **No schema change, no migration.** Your answers are D-138.

- **Every sentence here is a proposal.** The old-and-new list is in the PR body under "Wording for Shane to review
  before deploying". Read it before you deploy.
- **Built (all 10 requirements):** template fixes quote only what is not passing ("Found:" and "(partly passing)" are
  gone; "Passed on N of M pages."); each evidence item carries pass/fail; a deep-link note; plain sentence first with
  selectors, TTFB and raw-HTML terms behind a "Details" toggle that works without JavaScript; five robots.txt cases
  with their own titles, and "Stopped: robots.txt" for the operator; stopped scans show the form prefilled;
  "Nothing to fix" at 100/100; the host in the h1; dropped AI suggestions as a plain line under "How this site was
  read" and on the operator row; the validator drops scheme-less URLs and lowercase check IDs; the PDF says the same.
- **No score, status, weight or band changed:** every fixture equals its `expected.json`; CS-01..CS-05 untouched.
- **Changed outside the listed files, wording only:** evidence sentences in 12 check files and B1's title (D-140);
  one crawler sentence gains "by name" when robots.txt has a group for CrawlspaceBot (D-141).
- **Existing tests:** none deleted, skipped or weakened; no expected string in an existing test changed. One line of
  set-up in `tests/server/store.test.ts` (PRD-03's clip test) changed so its `> 2,000,000` precondition still holds.
- **Independent review (D-146):** 6 must-fix, 14 should-fix, 6 nits; all 6 fixed with tests, confirmed by a second
  pass, which found one regression in a fix (fixed). Recorded, not changed: see D-146.
- **Gate before (main 4b49f89):** not re-run locally after the merge; CI on 4b49f89: `check` and `docker` success. The
  PRD-03 head it merged ran lint 0, typecheck 0, `npm test` 713/713 (38 files), build 0, e2e 23/23, base-path 4/4.
- **Gate after (branch):** `npm ci` 0 (lockfile unchanged), lint 0, typecheck 0, `npm test` 766/766 (39 files), build 0,
  `npm run e2e` 31/31, base-path build 0, `npm run e2e:base-path` 4/4. CI results are in the PR body.
- **Not verified:** the live site and Render; a real phone; a screen reader (the toggle and headings were checked
  with axe and by keyboard in Chromium only); Safari and Firefox; the AI-written fix list with a real key (templates
  and a recorded reply only); `scripts/check-migrations.sh` and the Docker image locally (CI decides).

**Your hand steps, in order:**

1. You: set `CRAWLSPACE_TRUSTED_PROXY_HOPS` on Render (`docs/DEPLOY.md`, "Abuse limits, capacity and retention"), if
   not done: until then all visitors share 5 new scans an hour.
2. You: read the wording list in the PR and edit what you want (`src/lib/report/words.ts`, the check files).
3. You: start a manual deploy on Render and scan one site you own; paste a deep link too and look for the note.
4. You, if you want them changed: D-140 (what sits behind Details), D-141 (robots sentences), D-142 (what the
   validator drops).

## PRD-03: abuse limits, capacity and retention (scheduled run, 2026-11-30, branch `prd-03/abuse-capacity-retention`)

One pull request ("Crawlspace: PRD-03 abuse limits, capacity and retention"), base `main` (13e02b0, not moved). Whether
it was merged is in the PR and in the PRD-04 section above this one, if there is one. **Nothing was deployed**; no
Render or other hosting setting, environment variable or secret was touched; HubSpot and the model were never called.
**No schema change, no migration.** Your answers to the open questions are recorded as D-127.

- **Built (all 10 requirements, each with tests that failed first):**
  1. 5 new scans per client address per hour (the D-78 address, IPv6 by /64) and 60 an hour in total.
  2. The same address submitted again within 10 minutes gets the scan already queued, running or finished.
  3. PDF gate: count and insert in one transaction (20 posts at once on one scan stored 20 leads before, 10 now);
     5 per client and 50 in total per hour; 10 per scan stays.
  4. HubSpot only after the visitor ticks an unticked box; the box is shown only when HubSpot is on (D-132).
  5. Stored evidence clipped: 2,000 characters per text, 50 items per check, also URLs, skipped links and notes
     (1 MB `<h1>` on 3 pages: 2,106,537 characters stored before, under 100,000 now; same score and statuses).
  6. Retention: after 90 days a report's contents are emptied; the scan row, score and leads stay; its link says
     "This report has expired" with the form prefilled.
  7. A scan is stopped after 10 minutes and the queue moves on; a failure that cannot be recorded is logged; the
     page stops waiting a minute later.
  8. Public failures are fixed sentences; raw error text is in the log only, also for rows stored earlier.
- **Unchanged:** CS-01..CS-05, D-34 bands, weights, checks, every fixture and `expected.json`, the Prisma schema,
  the crawler (`src/lib/crawl`).
- **Existing tests changed:** two calls in `tests/server/lead-service.test.ts` now pass `{ consent: true }` (the sent
  and failed HubSpot paths need the tick now). Nothing deleted, skipped or weakened.
- **Independent review (D-136, second pass D-137):** 4 must-fix, 5 should-fix, 7 nits; the second pass found one
  more shape of the fourth must-fix. All fixed with tests. Recorded, not
  changed: reuse is per address, not per site; a crawl stopped at its deadline runs out on its own timeouts; the
  disk is not hard-bounded (retention is by age); the rest is in D-136.
- **Gate before (main, 13e02b0):** `npm ci` 0 (Prisma schema engine stubbed, D-99), lint 0, typecheck 0, `npm test`
  612/612 (33 files), build 0, `npm run e2e` 23/23, base-path build 0, `npm run e2e:base-path` 4/4.
- **Gate after (branch):** `npm ci` 0 (lockfile unchanged), lint 0, typecheck 0, `npm test` 713/713 (38 files),
  build 0, `npm run e2e` 23/23, base-path build 0, `npm run e2e:base-path` 4/4. CI results are in the PR body.
- **Not verified:** anything on Render or the live site; `scripts/check-migrations.sh` and the Docker image locally
  (CI decides); the client address behind Render's proxy; the consent box in a browser or with axe (the test harness
  keeps HubSpot off; it is tested by rendering the component); the expired and "did not finish" screens in a browser
  (unit-tested); a real phone; a screen reader. The browser tests run with the hourly limits raised in the harness.

**Your hand steps, in order:**

1. You: **before deploying this**, find and set `CRAWLSPACE_TRUSTED_PROXY_HOPS` on Render (`docs/DEPLOY.md`
   "Abuse limits, capacity and retention"). Until it is set, **all visitors together get 5 new scans and 5 PDF
   downloads an hour**. It needs the operator page on (password set) to read `/api/operator/client-address`.
2. You: read the new sentences (PR body, "New visitor-facing sentences"); PRD-04 owns the final wording.
3. You: start a manual deploy on Render, scan one site you own twice within 10 minutes (the second submit should
   open the same report), and download its PDF.
4. You, if you want them changed: 50 evidence items per check (D-130, my number); reuse per address or per site
   (D-129); the consent box hidden while HubSpot is off (D-132).
5. You: watch the disk. The limits slow a flood; they do not cap the database file (D-130, D-136).

## PRD-02 merged; flaky operator test fixed (2026-11-24, branch `fix/operator-auth-flaky-test`)

- **PRD-02 is on main:** PR #17 was merged by Claude on your instruction in chat on 2026-11-24 (merge commit ebc62a3;
  `check` and `docker` green on its head). Claude deployed nothing (Render auto-deploy is off, D-126).
- **Deployed and checked by you:** you reported in chat on 2026-11-24 that hand step 1 below is finished and it all
  works. Claude did not see the live site; the details (which site, which commit Render serves) are not recorded.
- **Flaky test (D-124) fixed:** `tests/server/operator-auth.test.ts` swapped a signature's last character for "A"
  and expected a refusal, which failed whenever the signature already ended in "A" (about 1 run in 16). It now swaps
  the last and the first character for one that always differs; both assertions are kept and one is added. Test
  only: no product code changed. Measured after the change: 0 of 4,000 fresh tokens were accepted after either swap.
- **Standing rule from you (2026-11-24):** Crawlspace PRs from scheduled runs may be merged once `check` and `docker`
  are green. It has to be written into each run's prompt.

**Your hand steps, in order:**

1. ~~You: start a manual deploy on Render, then scan a site you own that needs JavaScript: "How this site was read"
   should have no "rendering failed" line, and B and E should show results. Then paste a deep link of that site: the
   report should be for the home page.~~ Done by you on 2026-11-24.
2. You: for PRD-03, the limit numbers and `CRAWLSPACE_TRUSTED_PROXY_HOPS` on Render; for PRD-04, the wording
   (including the stop reasons and notes proposed in D-123).
3. You, if you want them changed: the three PRD-02 defaults (D-120, D-121, D-122).

## PRD-02: crawl correctness and politeness (scheduled run, 2026-11-23, branch `prd-02/crawl-correctness`)

**Merged on 2026-11-24 (PR #17, ebc62a3); hand step 1 below is done. The rest of this section is as written then.**

One draft PR ("Crawlspace: PRD-02 Crawl correctness and politeness"), base `main` (6365781, PR #16 merged), not merged.
**Nothing was deployed**; no Render, Cloudflare, Vercel or HubSpot setting, environment variable or secret was touched.
No schema change, no migration. Your OK on the scoring-adjacent requirements (4-6) is recorded as D-115.

- **Built (all 8 requirements, each with tests that failed first):**
  1. After a home redirect to another origin, that origin's robots.txt is read before anything else is requested
     there; 5xx, unreadable or "disallowed" stops the scan, naming the host. Also when the robots.txt itself redirects.
  2. A robots.txt that cannot be read (network error) stops the scan (Decision 10a).
  3. One per-host 1 request/second limit for the whole process (two scans started together: 0 ms apart before,
     ≥ 1,000 ms now).
  4. The crawl starts at the origin root whatever was pasted; the address as entered stays on the scan.
  5. A home page answering 4xx/5xx stops the scan; 401/403/429/503 stay an A4 finding (D-121).
  6. `rendered` on the snapshot; if any page could not be rendered, B1, B2, E1-E4 are "Not applicable: page could not
     be rendered" (score-neutral), and the report's "How this site was read" list and the PDF say rendering failed.
  7. `goodshop.test:7911` (host:port, no scheme) is accepted.
  8. IPv4-translated (`::ffff:0:0:0/96`) and local-use NAT64 (`64:ff9b:1::/48`) addresses are refused (D-117).
- **Scores change for some sites, as you approved:** a pasted deep link is now scored from the home page; a site whose
  home answers 404/500 gets "Not scanned" instead of a score; a scan where Chromium failed loses its B and E results
  instead of showing wrong ones (JS-only test shop with a failing renderer: 38.6 before, B and E N/A after).
  **Unchanged:** CS-01..CS-05, D-34 bands, `rules/weights.json`, every fixture and `expected.json`, each check's own
  logic, the Prisma schema, existing sentences on the report and the PDF.
- **Decisions:** D-115 (your OK), D-116 (run setup), D-117 (which IPv6 range), D-118 (limiter), D-119 (robots.txt),
  D-120 (origin root; pasted page is not a key page), D-121 (401 stays a finding), D-122 (N/A, one flag for the whole
  snapshot), D-123 (new wording, proposed: yours to edit in PRD-04), D-124 (flaky operator test, below), D-125 (review).
- **Independent review (D-125):** 1 must-fix, 4 should-fix, 10 nits. Fixed: the must-fix (robots.txt that redirects to
  another site), 2 should-fix (scheme detection, status-only stop) and 3 nits. Recorded for you, not changed: key pages
  that redirect to another origin are still followed without reading its robots.txt; one unrendered page makes B and E
  N/A for the whole report; the rest is listed in D-125.
- **Gate before (main, 6365781):** `npm ci` 0, lint 0, typecheck 0, `npm test` 534/534 (32 files), build 0,
  `npm run e2e` 23/23, base-path build 0, `npm run e2e:base-path` 4/4.
- **Gate after (branch, c8d4e08 plus docs):** `npm ci` 0 (lockfile unchanged), lint 0, typecheck 0, `npm test`
  612/612 (33 files), build 0, `npm run e2e` 23/23, base-path build 0, `npm run e2e:base-path` 4/4. No existing test
  was deleted, skipped or weakened. CI results are in the PR body.
- **Flaky test found, not caused by this branch (D-124):** `tests/server/operator-auth.test.ts:48` fails about 1 run
  in 16 on any branch (measured 252 of 4,000). If CI's `check` goes red on that line, re-run it.
- **Not verified:** anything on Render (whether Chromium ever fails to render there, which is what requirement 6
  guards against); `scripts/check-migrations.sh` and the Docker image locally (D-26, D-71; CI decides); a real
  NAT64/SIIT network (requirement 8 is tested against the address check only); live sites (all crawl tests use the
  local fixture server).

**Your hand steps, in order:**

1. You: review the draft PR; merge it once `check` and `docker` are green. Merge order: #16 is already in main, so
   this PR goes straight onto main. Claude does not merge.
2. You: start a manual deploy on Render (auto-deploy is off), then one scan of a site you own that needs JavaScript.
   In the report's "How this site was read" list there should be **no** "rendering failed" line, and B and E should
   show results. If the line is there, Chromium is failing on Render: send the lines under it.
3. You: paste a deep link of your own site (for example a product page): the report should be for the home page.
4. You: decide the three defaults you can still change: 401 home page stops or stays a finding (D-121); one
   unrendered page voids B and E for the whole report, or only for that page (D-122); a pasted product page counted
   as a key page or not (D-120).
5. You: the new stop-reason and note wording is proposed only (D-123); edit it with PRD-04.
6. You, later: a small PR for the flaky operator test (D-124).

## PRD-01 Phase A: headless browser isolation (scheduled run, 2026-11-22, branch `prd-01/browser-isolation`)

One draft PR, #16 ("Crawlspace: PRD-01 Phase A, headless browser isolation"), not merged. **Nothing was deployed**; no
Render, Cloudflare, Vercel or HubSpot setting, environment variable or secret was touched. Main was at 358a5ba (not
moved). Phase B not started (Decision 9b).

- **Env (req. 1, D-109):** Chromium now gets only `HOME`, `PATH`, `TZ`, `LANG`, `LC_ALL`, `TMPDIR`,
  `PLAYWRIGHT_BROWSERS_PATH`. On main the real Chromium processes carried the dummy secrets
  (`tests/crawl/render-env.test.ts`: 6/6 failed on main, 6/6 pass).
- **Read-only `/app` (req. 2, D-110):** installed and built as root; only `/data` is `node`'s; the build fails if
  `node` could write under `/app`. CI smoke step 8: every create/write under `/app` refused, no `EACCES` in the log.
  Open question 2 answered: Next did not need `.next/cache` writable (CI smoke; local e2e 23/23 with the server as a
  non-root user).
- **Sandbox (req. 3, D-108):** tried first; if refused, today's `--no-sandbox` launch and one log line. **CI's `docker`
  job refused it:** `FATAL:...zygote_host_impl_linux.cc:129] No usable sandbox!` (no user namespaces for the app
  user). So `--no-sandbox` stays in effect there. Render: not verified. Locally, as an unprivileged user, it ran ON.
- **No secret through Chromium (acc. 3, D-112):** CI smoke step 9 (dummy secrets only): no secret in the rendered page
  or in any of 5 Chromium process environments.
- **Fix-forward (req. 4, D-111):** `docs/DEPLOY.md` records Playwright 1.63.0 / Chromium 153.0.8010.12; npm's latest
  is 1.65.1; not bumped here.
- **Gate before (main, 358a5ba):** `npm ci` 0, lint 0, typecheck 0, `npm test` 520/520 (30 files), build 0,
  `npm run e2e` 23/23, base-path build 0, `npm run e2e:base-path` 4/4.
- **Gate after (branch):** `npm ci` 0, lint 0, typecheck 0, `npm test` 531/531 (32 files), build 0, `npm run e2e`
  23/23, base-path build 0, `npm run e2e:base-path` 4/4. CI: `check` and `docker` success on 9d34fb4; `docker`
  success on 0237c0a. Final CI results are in the PR body.
- **Residual risk, measured (D-112):** in CI's image the server's `/proc/<pid>/environ` is readable by `node`. With the
  sandbox refused, native code in a compromised renderer (needs a Chromium exploit) could still read it and `/data`.
  That is Phase B. Page JS cannot (blocked by interception; checked).
- **Not verified:** anything on Render (sandbox, launch, memory); the Docker build locally (D-71).
- **Overnight review (comment on #16):** 0 must-fix, 3 should-fix, 4 nits. Fixed the sticky fallback and its missing
  test (D-114), this step-3 wording, the D-108 count and one nit (Dockerfile `-print`). Gate after: see the PR body.

**Your hand steps, in order:**

1. You: review draft PR #16; merge it once `check` and `docker` are green. Claude does not merge.
2. You: start a manual deploy on Render (auto-deploy is off), then the smoke test from `docs/DEPLOY.md` (owner's
   steps 6-7): health route, one full scan of a site you own that needs JavaScript, its PDF, restart, reopen.
3. You: in Render's logs after that scan, look for `crawlspace: Chromium sandbox refused, rendering with --no-sandbox`.
   Present = Render has no user namespaces either; scans still work as before and Phase B (Decision 9b) is the next
   step. Absent **and** the scan rendered = the sandbox is on; absent with no rendered scan tells you nothing. A line
   `sandboxed Chromium launch failed for another reason` is not a refusal (D-114). Details: `docs/DEPLOY.md`
   "Headless browser isolation", "On Render after deploying this".
4. If Chromium fails to launch on Render (scans fail; `browserType.launch` errors in the log), or the log shows
   `EACCES`/`EROFS`: roll back to the previous deploy in Render's dashboard and send the log lines
   (`docs/DEPLOY.md` "Headless browser isolation").
5. You, later: a Playwright bump to a current release (1.65.1 seen on 2026-11-22) as its own PR (D-111).

## PDF panel move + opt-in base path for assess hosting (scheduled run, 2026-11-21, branch `leadmagnet/2026-11-21`)

One draft PR ("Crawlspace: PDF panel after "Fix these first" + opt-in base path for assess hosting"), not merged.
**Nothing was deployed**; no Render, Cloudflare, Vercel or HubSpot setting, environment variable or secret was touched.
Main was at ad0e62a (not moved). PR #14 untouched.

- **Rank 9, Decision 4b (D-102):** the PDF panel now sits just after "Fix these first". No new copy, same gate.
  `e2e/pdf-panel-position.spec.ts` failed on main, passes. You asked on Nov 20 for the box "above the report"; 4b is
  the approved placement. Higher is your call. The panel still says "The report above is free either way" (PRD-04).
- **Base path (D-103, D-104):** build-time `CRAWLSPACE_BASE_PATH` (e.g. `/agent-check`) → Next `basePath`; validated,
  a bad value fails the build. Unset = served at the root as before. One helper (`src/lib/base-path.ts`) for every URL
  Next does not prefix (fetch, form actions, operator export links, API redirects, the operator cookie path, the
  HubSpot `pageUri`). `Dockerfile` build ARG; `render.yaml` commented-out option. One test changed, stricter:
  `single-path.test.ts` now requires browser fetches to go through `withBasePath("/api/…")`.
- **Proxy template (D-106):** `deploy/cloudflare-worker/` (Worker, `wrangler.toml.example`, README with your steps);
  `docs/DEPLOY.md` "Serving at a path". **`CRAWLSPACE_TRUSTED_PROXY_HOPS` (D-105):** one more hop through the proxy,
  but too high for direct requests to `crawlspace.onrender.com`; default unchanged.
- **Gate before (main, ad0e62a):** lint 0, typecheck 0, `npm test` 414/414 (28 files), build 0, e2e 21/21: all exit 0.
- **Gate after:** lint 0, typecheck 0, `npm test` 520/520 (30 files), build 0 (unset) and 0 (`/agent-check`),
  `npm run e2e` 23/23, `npm run e2e:base-path` 4/4: all exit 0. A bad value (`bad/`) fails the build (exit 1).
  `scripts/check-migrations.sh` and Docker cannot run here (D-26, D-71); CI decides them. CI gets two new steps.
- **Not verified:** a base-path deploy on Render; the Worker in Cloudflare's runtime; whether `assess` is behind
  Cloudflare's proxy; what Render does with the Worker's `X-Forwarded-Host` / `X-Forwarded-For` (operator same-origin
  check, D-104); the Docker build with the ARG (CI's `docker` job builds it without one).

**Your hand steps, in order:**

1. You: pick the path name (rules: starts with `/`, no trailing slash, letters, digits, `-`, `_`).
2. You: review the draft PR and merge after CI. The nightly merge loop treats crawlspace as production and will only
   queue it.
3. You: on Render set `CRAWLSPACE_BASE_PATH` (passed to the Docker build as a build arg), change the health check path
   to `<path>/api/health`, redeploy.
4. You: deploy the Worker (`ORIGIN`, `BASE_PATH`) and add the route `assess.labintelligence.co<path>*` in Cloudflare
   (`deploy/cloudflare-worker/README.md`).
5. You: re-run the smoke test at the new URL (scan, PDF, reopen); check the Use-Case Scorer Lite still works.
6. You, optional: HubSpot leads from the PDF gate: set `CRAWLSPACE_HUBSPOT_ENABLED=1` plus `HUBSPOT_PORTAL_ID` and
   `HUBSPOT_FORM_GUID` (`src/server/hubspot.ts`).
7. You: revisit `CRAWLSPACE_TRUSTED_PROXY_HOPS` (D-105) through the new URL and directly.

## WebRTC guard (2026-11-20, branch `fix/webrtc-guard`)

Review rank 2 (SEC-1) from PR #11's `docs/REVIEW-2026-11-20.md`: a scanned page's JavaScript could send UDP to
loopback and private addresses through WebRTC. Fixed in `src/lib/crawl/render.ts` with Chromium flags that allow only
proxied UDP (the proxy is dead) and an init script that removes the WebRTC constructors (D-100). Test
`tests/invariants/cs03-webrtc.test.ts` failed first (2 packets reached a loopback STUN listener), passes after. Gate:
lint, typecheck, `npm test` 406/406, build, e2e 18/18, all exit 0. Follow-up commit: a second test checks the launch flags
alone, without the init script (56 packets without the flags, 0 with); gate after merging main: lint, typecheck, build exit 0, `npm test` 414/414 in
28 files, e2e 21/21. Not verified on Render. You: review the draft PR,
merge after CI, deploy with the review fixes (PR #11).

## Backlog from the 2026-11-20 review (approved 2026-11-20, D-101)

In order. Each PRD is in `docs/prds/` (index: `docs/prds/README.md`), status Proposed; none is started.

1. ~~You: rank 1, the live smoke test (scan a site you own that needs JavaScript, PDF, restart, reopen).~~ Done by you
   on 2026-11-20: full scan of labintelligence.co, PDF download, report survives a restart, security headers live
   (recorded in `docs/RELEASE_NOTES.md`).
2. You: Decision 6a, set `CRAWLSPACE_TRUSTED_PROXY_HOPS` (`docs/DEPLOY.md`); PRD-03 depends on it.
3. Rank 9 (Decision 4b): move the PDF panel to just after "Fix these first" (no new copy; small).
4. PRD-01 Headless browser isolation (SEC-2; SEC-1 is done in PR #12).
5. PRD-02 Crawl correctness and politeness (needs your OK on scoring-adjacent behaviour).
6. PRD-03 Abuse limits, capacity and retention (limit numbers are yours).
7. PRD-04 Report and fix-list copy (wording is yours).
8. PRD-05 Visual and accessibility polish.
9. PRD-06 Demo script and dogfood assets.
10. Chores: SEC-7 (`prisma` CLI to devDependencies), CQ-11, NEXT item 7b.

## Closeout follow-up: five-lens review and must-fix fixes (scheduled run, 2026-11-20, branch `closeout/2026-11-19`)

One draft PR ("Crawlspace: closeout pack + five-lens review (docs)"), not merged. **Nothing was deployed**; no hosting
account, environment variable or secret was touched. Last night's run wrote the closeout docs (D-82..D-87) and stopped
on its usage limit before the review; this run did the review and the PR.

- **Review:** five lenses (UX/demo, design, accessibility, security, code/tests) by agents that had not seen the
  closeout work, then a product-owner agent ranked everything: `docs/REVIEW-2026-11-20.md`. 48 findings (0 Blocker,
  15 Major, 33 Minor) → 34 work items: **13 must-fix, 12 should-fix, 9 later**. No PRDs written (they need your OK).
- **Fixed here (7 must-fix, each with a test that failed first):** scan queue race (D-92), cubic PDF line wrapping
  (D-93), start-up failure cached until restart (D-94), unbounded POST bodies (D-95), security headers without a
  script CSP (D-96), evidence glued to its URL and the "Every check" scroll box unreachable by keyboard at 200% zoom
  (D-97). Links to the missing review file in `docs/DEMO.md` and `docs/RELEASE_NOTES.md` now point at the review (D-98).
- **Not changed:** scoring, checks, D-34 bands, SSRF guard, crawler, schema. No test deleted, skipped or weakened.
- **Local gate (D-99):** `npm ci` (Prisma schema engine stubbed, D-26), lint, typecheck, `npm test` 412/412 (27 files;
  was 405 in 26), build, e2e 21/21 (was 18): all exit 0. The same gate on the branch before the fixes: all exit 0,
  405/405 and 18/18, so nothing was already failing. `scripts/check-migrations.sh` and the Docker image cannot run
  here (D-26, D-71); CI decides them.
- **Not verified:** anything on the live site beyond read-only GETs (no scan, PDF or operator flow; no live headers);
  which commit Render serves; Chromium on Render; the exec brief's contents (D-98); real fonts, Safari, a screen reader.
- **Still open, highest first:** rank 2 (WebRTC can reach private addresses from the scanner's browser; crawler code,
  so not done here), ranks 7-9 (copy), rank 10 restructure, then the should-fix list in the review.

**Your hand steps, in order:**

1. You: review the draft PR; merge it once both CI jobs are green. Claude does not merge.
2. You: deploy that commit on Render, then run one full scan of a site you own that needs JavaScript on
   https://crawlspace.onrender.com, download its PDF, restart the service and reopen the report (review rank 1).
   Check that B and E results look rendered.
3. You: check `curl -sI https://crawlspace.onrender.com/` shows the new headers and no `X-Powered-By`.
4. You: answer the 11 decisions in `docs/REVIEW-2026-11-20.md`, at least 2, 3, 4 and 8 before the demo or the post;
   then ask for the rank 2 fix as its own small run, and for the PRDs.
5. You: open the exec brief (https://claude.ai/artifact/FDRk4Cu9K2U8o6usqr3iKH) and check its verdict matches the
   review (D-98).
6. You: still open from the closeout: click through `docs/DEMO.md` and change its marks (D-87); edit the LinkedIn drafts;
   read the Render bill into `docs/RELEASE_NOTES.md` (D-85); the `CRAWLSPACE_TRUSTED_PROXY_HOPS` step (`docs/DEPLOY.md`).

## Operator-login fixes (scheduled run, 2026-11-19, branch `fix/operator-login`)

One draft PR ("Crawlspace: operator-login fixes (limiter race, lockout, session token)"), not merged. **Nothing was
deployed**; no hosting account, environment variable or secret was touched. It fixes the three operator-login items
that kept `/operator` off (D-44, D-72), so the page can be turned on once this is merged and deployed.

- **Item 1, limiter race (D-76):** "is this address full?", the password comparison and the count are now one
  synchronous step after the body is read. 40 wrong passwords sent at once: 10 compared, 30 refused unchecked.
- **Item 2, lockout (D-77, D-78):** one limit per client address instead of one for everybody; after 50 wrong
  passwords from all addresses in 15 minutes, checks slow to one a second in an ordered, bounded line. **This needs
  `CRAWLSPACE_TRUSTED_PROXY_HOPS`, which is unset by default** because the right number for Render is not documented
  and a number that is too high is worse than none. Until Shane sets it (hand step 3), anyone can still keep the
  operator locked out with 10 wrong passwords every 15 minutes; guessing stays bounded either way.
- **Item 5, session token (D-79):** signed with a random key that lives only in the running process, not with the
  password. A restart or deploy signs the operator out; signing out ends the session everywhere. No new secret.
- **Item 7, first half:** tests drive the login route's 429 path (JSON and form).
- **Also in the PR:** sign-in bodies over 8,192 bytes refused unread; a malformed cookie is 401 instead of an error;
  `GET /api/operator/client-address` (signed in only) to find the proxy number; the sign-in page has a fixed
  "Sign-in is busy" sentence (D-80).
- **Security review (D-81):** two passes by agents that had not seen the work. Pass 1: 3 must-fix, all fixed by a
  redesign with tests. Pass 2: 0 must-fix. The rest is listed in the PR.
- **Not changed:** scoring, checks, D-34 bands, the SSRF guard, the crawler, the public scan/report/PDF flow,
  the schema (no migration), `tests/unit/single-path.test.ts`. No test deleted, skipped or weakened; the existing
  operator tests are untouched.
- **Local gate:** `npm ci` (Prisma schema engine stubbed, D-26), lint, typecheck, `npm test` 405/405 (26 files; was
  347 in 24), build, e2e 18/18 (was 17): all exit 0. `scripts/check-migrations.sh` cannot run here (D-26); CI decides
  it. Docker cannot build here (D-71); the `docker` CI job decides the image. CI results are in the PR description.
- **Residual risk:** `docs/DEPLOY.md` "Operator sign-in" lists six items; D-77 to D-79 have the reasoning.
- **Still open from the review list below:** item 4 (PDF-gate rate limit), item 6 (`single-path.test.ts` allowlist,
  needs the owner's OK), item 7 second half (PDF "deterministic bytes" test).

**Shane's hand steps for this PR:**

1. Review the draft PR; merge it once both CI jobs are green. Claude does not merge.
2. Deploy that commit on Render, then set a long random `CRAWLSPACE_OPERATOR_PASSWORD` (12 characters or more) and
   sign in once over HTTPS; check the `cs_op` cookie is `Secure` and `HttpOnly`.
3. Follow `docs/DEPLOY.md` "Finding `CRAWLSPACE_TRUSTED_PROXY_HOPS` on Render" (about ten minutes, signed in). Until
   then the sign-in limit is shared by all addresses.
4. Expect to sign in again after every deploy or restart.

## Report title fix (2026-11-19, branch `fix/report-title-race`)

PR #7 (deploy files) was merged by Claude on the owner's instruction on 2026-11-19; nothing is deployed. CI on the merge
commit (1536017) was red on `check`: the a11y e2e noted as a flake in D-74 failed again. Diagnosed and fixed (D-75):
with Next's streaming metadata, the report appeared for about 300 ms with no page title when progress refreshed into
the report. `next.config.ts` now turns streaming metadata off; the old test is unchanged and a new e2e watches for a
title-less moment. Left alone: a 2 to 5 ms moment without a title when the form navigates to the progress page.

## Deploy files for Render (scheduled run, 2026-11-19, branch `deploy/render`)

The owner chose Render on 2026-11-18 (D-08 settled, D-65). This run added the deploy files as one draft PR
("Crawlspace: Dockerfile and Render blueprint (not deployed)"). **Nothing was deployed**: no Render account, API or
CLI was touched, no environment variable or secret was set anywhere, and `render.yaml` holds no secret values.

- **Added:** `Dockerfile` + `.dockerignore` (Node 22 bookworm, Chromium for the locked Playwright, one process, D-66);
  `scripts/docker-entrypoint.sh` (listens on `0.0.0.0:$PORT`, 7900 when unset; the app runs as non-root `node`;
  D-67, D-68); `GET /api/health` with a unit test and an e2e (D-69); `render.yaml` (one Docker web service, one
  instance, no autoscaling, disk at `/data`, `DATABASE_FILE=/data/crawlspace.db`, health check `/api/health`,
  auto-deploy `"off"`, four secret keys without values; D-70); a `docker` job in CI plus `scripts/docker-smoke.sh`
  (D-71); `docs/DEPLOY.md` "Render" section; decisions D-65..D-73.
- **Not changed:** scoring, checks, D-34 bands, schema, SSRF guard, existing JSON API contracts, `package.json`
  scripts (`npm start` is still port 7900), the `check` job's steps. No test deleted, skipped or weakened.
- **Local gate:** `npm ci` (Prisma schema engine stubbed, D-26), lint, typecheck, `npm test` 347/347 (24 files),
  build, e2e 16/16: all exit 0. `scripts/check-migrations.sh` cannot run here (D-26); CI decides it. No schema change.
- **Docker in the sandbox:** the image could **not** be built here (a Docker daemon starts, but the sandbox proxy
  refuses pulls from Docker Hub and Prisma's engine download). The image is verified only by the new CI job. The
  entrypoint script itself was run here against the local build: port 10000 honoured, app as `node`, database created
  in a root-owned directory, health route and home page 200, health route did not create the database.
- **CI on the PR:** first push (1c6a0cf): `docker` failed at step 6 of the new smoke script (a wrong `docker top`
  call in the script; the image had built, Chromium had launched and both pages had answered 200) and `check` failed
  on one e2e, 15 of 16 passed (see the flake below). Second push (664a703): `check` success (e2e 16/16, migrations
  match), `docker` success (all 7 smoke steps). The result for the final commit is in the PR description.
- **Flake seen once, not fixed (D-74):** on 1c6a0cf `e2e/a11y.spec.ts:29` failed with axe `document-title (serious)`
  on the report in light mode. The same test passed on main (eccd4c3), locally, and on the next push with no change to
  the page or the test. It is design-pass code this run may not touch. If it comes back, look at the moment the
  report page swaps from progress to report (`generateMetadata` in `src/app/scans/[id]/page.tsx`); that cause is a
  guess, not a finding.

**Operator sign-in (was: caveat).** The Phase 4 review's operator-login items 1, 2 and 5 are fixed on
`fix/operator-login` (D-76, D-77, D-79; see the top section). What is true now: the limit holds for requests that
arrive together; a stolen cookie gives no way to test password guesses offline; a restart, a deploy, a password change
or signing out ends the session. What remains: per-address limiting, and with it protection against being locked out
by someone else, starts only when `CRAWLSPACE_TRUSTED_PROXY_HOPS` is set after a check on Render (D-78); during a
flood from many networks sign-in can answer "busy"; a copied cookie works until it expires (12 h), sign-out or a
restart. **`CRAWLSPACE_OPERATOR_PASSWORD` may be set once that PR is merged and deployed, not before.** Item 3
(`?pdf=` text on the page, and `/operator?error=`) was already fixed by the design pass (D-61; codes map to fixed
sentences in `src/lib/report/words.ts`, tested in `tests/unit/present.test.ts` and `e2e/scan.spec.ts`).

**Not verified** (full list with reasons in `docs/DEPLOY.md` "Not verified", 10 items): outbound connections from
Render to arbitrary hosts and ports (D-22; Render's docs only say port 25 is blocked); the image building and running
on Render itself; who owns the disk mount; memory on any instance type; shared memory / init for Chromium on Render;
the minimum disk size; Blueprint creation details (empty `sync: false` values, first deploy with auto-deploy off);
the `x-forwarded-proto` header on Render; prices (none quoted); a full scan inside the image (CI only proves Chromium
launches there). Item 11, added by the operator-login run: what `X-Forwarded-For` holds on Render.

**Shane's hand steps, in order** (details in `docs/DEPLOY.md` "The owner's steps"):

1. Review the draft PR; merge it once both CI jobs are green. Claude does not merge.
2. In Render, create a Blueprint from this repository (`render.yaml`).
3. Pick a paid instance type (a disk needs one); check the price that day.
4. Set the secrets: `CRAWLSPACE_OPERATOR_PASSWORD` only if the deployed commit has the operator-login fixes (else
   leave it unset); `CRAWLSPACE_TRUSTED_PROXY_HOPS` empty; `ANTHROPIC_API_KEY` optional; HubSpot IDs unset.
5. Start the first deploy (auto-deploy is off).
6. Check `https://<service>.onrender.com/api/health` → 200 `{"status":"ok"}`.
7. Run one scan of a site you own; restart the service; open the report again (proves Chromium, outbound, disk).
8. Sign in to `/operator` (items 1, 2 and 5 are fixed on `fix/operator-login`: deploy that first), then find and set
   `CRAWLSPACE_TRUSTED_PROXY_HOPS` (`docs/DEPLOY.md`).
9. Set up SQLite backups (the file holds lead emails).

## Design pass (scheduled run, 2026-11-18, branch `design/impl`)

Built the Claude Design look (`docs/design/`) into every page, designed and built the gap screens, ran three
independent reviews (design fidelity, UX, accessibility) and fixed what they found. Presentation only: scores, D-34
bands, checks, schema and JSON API contracts unchanged. One PR, not merged.

- **Built:** tokens light + dark (D-48), header/footer with the canvas mark (D-54), scan form, progress, report
  (desktop + 390 px), PDF panel, scan stopped / robots finding, not-found, operator sign-in / turned off / signed in,
  PDF restyle (D-57, D-64).
- **Gap artboards added:** Operator, OperatorSignIn, LeadStates, ScanOutcomes, PdfReport (in `canvas.json`).
- **Left out on purpose:** site-type picker (D-51, needs an API field), per-page progress (D-50), "Up to +N" gains
  (D-53), emailed PDF (D-52).
- **Review fixes:** D-60..D-64; PRD §9 DR-1..DR-12. axe: 0 violations on 9 screens in light and dark (`e2e/a11y.spec.ts`).
- **Not fixed (listed in the PR):** A2 evidence names `rules/agents.json` (engine text); operator failed rows don't
  show the reason (needs `listScans` to return `error`); px font sizes, not rem; scores keep one decimal (D-34).
- **Local gate:** npm ci, lint, typecheck, npm test 344/344, build, e2e 15/15 all exit 0. `scripts/check-migrations.sh`
  can't run here (Prisma schema engine stubbed, D-26), so CI decides it; no schema change in this pass.

**Shane's hand steps:** open the Design canvas (https://claude.ai/artifact/YWkK9NBQxuzFhvWeVhVU45) and add the five gap
artboards if you want them there; run the README demo; review the PR; merge or not.

Written at the end of the Phase 4 run (2026-11-18, branch `phase-4`, PR "Crawlspace Phase 4: lead capture, operator
page, PDF export, deploy notes"). Phases 1–4 of PRD §8 are built; nothing is deployed.

## What Phase 4 built

- Report page: overall score shown over 100, an A–F grade per category (A 90+, B 80+, C 70+, D 60+, F below), Lab
  Intelligence branding in the header and footer (D-33, D-34). Scores, weights and checks unchanged.
- PDF export (pdf-lib, no browser, D-37): branded header/footer with the business address and page numbers on every
  page, score, grades, fix list, every check with evidence, crawl summary.
- Email gate in front of the PDF only (D-35, D-38): email stored locally in SQLite (`Lead` table, new migration);
  optional HubSpot Forms submission behind `CRAWLSPACE_HUBSPOT_ENABLED=1`, off by default, tested only with a mocked
  HTTP client (D-36).
- Operator page `/operator` (password env var, no accounts, D-39): scans with score, grades and lead count; latest
  leads; rerun; CSV export of scans and leads; ungated PDF per scan (D-40).
- `docs/DEPLOY.md`: runtime needs, three options with the work each needs, a pre-launch checklist (D-43).
- README: status, env vars, demo script (the Phase 4 gate); `npm run demo`.

## Review run (scheduled, 2026-11-18)

An independent review of the PR found 0 must-fix, 7 should-fix, 7 nits (D-44). CI then exposed **1 must-fix the review
missed**, now fixed: scan ids starting with "-" (≈ 1 in 64) were exported as `'-…` by the CSV formula guard, so
`scan_id` in the CSVs matched no scan (D-46; `newScanId()` no longer emits a leading "-"; test in `csv.test.ts`). Gate re-run on
5360a42: `npm ci` (Prisma schema-engine stubbed, D-26), lint, typecheck, `npm test` 335/335 after the fix, build, e2e 7/7 — all exit 0.
CI on b200f46: pull_request run green, push run red on a CS-02 timing race in Phase 2 code (999 ms gap; D-45). Fixed
on this PR (D-47): the limiter returns the granted start time and the fetcher logs it. Should-fix, to do before any deploy
(status as of the operator-login run, 2026-11-19: 1, 2, 5 and the first half of 7 **done** on `fix/operator-login`;
3 **done** earlier; 4, 6 and the second half of 7 **still open**):

1. Login limiter: `blocked()` runs before the body is read and `fail()` after, so concurrent requests skip the 10/15 min
   limit (`src/app/api/operator/login/route.ts:15-23`). **Done: D-76.**
2. Login limiter is one global counter checked before the password: anyone can keep the operator locked out.
   **Done: D-77, D-78** (per-address limiting takes effect once `CRAWLSPACE_TRUSTED_PROXY_HOPS` is set).
3. `/scans/<id>?pdf=<text>` shows arbitrary text in the alert box on the branded page (escaped, not XSS); use error codes.
   Same pattern on `/operator?error=`. **Done earlier: D-61.**
4. PDF-gate rate limit is count-then-insert without a transaction; concurrent posts can exceed 10/scan/hour. **Still open.**
5. Session token is HMAC keyed directly by the password: a stolen cookie allows an offline dictionary attack. **Done: D-79.**
6. `single-path.test.ts` allowlist widened to include `hubspot.ts` (D-42): needs the owner's explicit OK. **Still open.**
7. No test drives the login route's 429 path; the PDF "deterministic bytes" test compares extracted text, not bytes.
   **First half done** (`tests/server/operator-login-route.test.ts`); **second half still open.**

## Owner hand steps

1. Review the PR; run the README **Demo script** locally (`npm ci && npm run demo`).
2. Merge or not. Claude does not merge.
3. Only if wanted: create a HubSpot form with an `email` field, set `CRAWLSPACE_HUBSPOT_ENABLED=1`,
   `HUBSPOT_PORTAL_ID`, `HUBSPOT_FORM_GUID`, submit one test email and confirm it lands in HubSpot (never exercised live).
4. Decide D-08 (where to deploy) using `docs/DEPLOY.md`, and the wording under the email field (privacy line).
5. Still open from earlier phases: one live scan of a Shane-owned site into `examples/` (D-18); verify AI user agents
   into `rules/agents.json` (D-10); set `ANTHROPIC_API_KEY` once to see the AI-written fix list (D-25).

## Not done / left for later

- No deploy. (The Dockerfile and `render.yaml` came later: see the top section, D-65.)
- No double opt-in or emailed reports (D-38); no lead deletion UI (delete rows in SQLite if someone asks).
- The `Lead` migration is hand-written; Prisma's own check runs only in CI (D-41).
- Limiters (login, PDF gate) and the scan queue are in memory: one process only.
- Non-Latin-1 text in the PDF is replaced with `?` (standard fonts).
