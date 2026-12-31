# Crawlspace: technical write-up

Build-log #25, written 2026-12-12 from main 575505b. A sample build on synthetic fixture sites and sites Shane owns;
no clients, no usage figures. Every claim cites a decision (D-), pull request (PR #), file or test. The non-technical
version is `docs/BRIEF.md`.

## What it does

`scanUrl` (`src/lib/crawl/pipeline.ts`) is the one path shared by the web UI and the CLI: SSRF guard → polite crawl
(CrawlspaceBot, robots.txt, at most 15 pages, 1 request a second per host, GET only) → sandboxed headless Chromium →
18 checks → score → fix list (`README.md`). Scans run one at a time in the app process and are stored with their
report in SQLite (D-29).

## Architecture and stack

| Layer | Choice | Source |
|---|---|---|
| App | Standalone Next.js 16, no accounts or orgs, port 7900 | D-01; `package.json` |
| Snapshot | A zod type: fetched files plus rendered DOM, loaded from disk fixtures or the crawler | `src/lib/snapshot/`; `docs/PRD.md` §6 |
| Checks | One pure file per check (A1–F2), a registry, weighted scoring with weights as data | `src/lib/checks/`; `src/lib/score.ts`; `rules/weights.json`; D-11 |
| Crawler | undici fetcher, robots.txt, process-wide per-host limiter, SSRF guard, Playwright renderer | `src/lib/crawl/`; D-20, D-22, D-118 |
| Fix list | Model behind an interface, validator, template fallback | `src/lib/fixlist/`; D-25, D-28 |
| Storage | SQLite through Prisma 7 with the better-sqlite3 adapter | D-03; `prisma/schema.prisma` |
| PDF | pdf-lib from the stored report, no browser | D-37 |
| Impostor check | Pure classifier of cited hosts, public suffix list via `tldts`, one live adapter (Perplexity), recorded answers for tests | `src/lib/impostor/`; `src/server/answer-engines.ts`; D-176 to D-188 |
| Hosting | Docker (`node:22-bookworm`, Chromium), one Render instance, 1 GB disk at `/data`, auto-deploy off; Cloudflare Worker for the public path | D-65 to D-70, D-147; `render.yaml`; `deploy/cloudflare-worker/` |

## The hard problems and how they were handled

**1. Rendering untrusted pages without letting them reach the network.** Chromium never fetches anything itself: the
document comes from the fetcher's bytes, scripts and XHR go through the guarded fetcher, everything else is aborted,
DNS is off and the proxy is dead (D-20, `src/lib/crawl/render.ts`). The five-lens review then found page JavaScript
could still send UDP to private addresses through WebRTC; a test caught 2 packets reaching a loopback listener before
the fix and 0 after, and a second test showed 56 packets without the launch flags and 0 with them (D-100, PR #12,
`tests/invariants/cs03-webrtc.test.ts`). PRD-01 Phase A stripped Chromium's environment to seven variables, made `/app`
unwritable for the app user, and tries Chromium's sandbox first; CI's Docker job refused the sandbox ("No usable
sandbox!"), so `--no-sandbox` remains there, and Render's behaviour is **not verified** (D-108 to D-112, PR #16).

**2. The SSRF guard.** A scan refuses an address if any resolved IP is non-public, re-checks at connect time, refuses
credentials in URLs and ignores `HTTPS_PROXY`, because a proxy would hide the real destination (D-22,
`src/lib/crawl/ssrf.ts`, `ip.ts`). PRD-02 added the IPv4-translated and local-use NAT64 ranges (D-117, PR #17). No
environment variable can relax it (`README.md`); tests reach 127.0.0.1 fixture sites through an in-process harness
instead (D-23, D-27).

**3. Politeness that holds across concurrent scans.** CS-02 is an invariant test (`tests/invariants/cs02-politeness.test.ts`).
A CI run once failed it at 999 ms against a 1,000 ms floor; the limiter now returns the granted start time (D-45,
D-47). PRD-02 made the limit process-wide: two scans started together went from 0 ms apart to at least 1,000 ms
(D-118, `NEXT.md`). robots.txt is read again after a cross-origin redirect, and an unreadable one stops the scan (D-119).

**4. A fix list that cannot invent things.** The validator drops any suggestion whose check is not a failing input,
whose cited URL (in a field or in prose) is not input evidence, or whose prose names an unknown check ID; unparseable
output falls back to templates, and drops are counted and shown (D-28, D-142, CS-04,
`tests/invariants/cs04-fixlist.test.ts`). It was proven offline against recorded replies written to contain invented
items; no live model call is made in build runs (D-25). The live site uses templates ("Imported from chat",
`docs/DECISIONS.md`).

**5. Scoring that is honest about what does not apply.** Pass 1, partial 0.5, fail 0, weighted over applicable checks
only, rounded to 0.1 (D-11). CS-05 proves N/A never moves the score (`tests/invariants/cs05-na-neutral.test.ts`). If any
page could not be rendered, the JavaScript-dependent checks become N/A instead of showing wrong results (D-122). Grades
are presentation only: A ≥ 90, B ≥ 80, C ≥ 70, D ≥ 60 (D-34).

**6. Scanning a tool served under a path.** Crawlspace could not score itself: every scan starts at the host root and
`crawlspace.onrender.com/` answers 404 (D-167). PRD-07 made a 404/410 root with a deeper entered path scope the scan
to that path (D-168, D-169, PR #26). Self-score then went 75.6 → 95.1 → 100 after adding Organization JSON-LD,
OpenGraph and a host-root robots.txt redirect (D-170, D-172, PR #28, PR #30, `docs/DEMO.md`).

**7. One small instance on the public internet.** PRD-03 added per-address and global hourly scan limits, a 10-minute
same-URL reuse window, transactional PDF-gate counting (20 concurrent posts stored 20 leads before, 10 after),
evidence clipping (2,106,537 stored characters before, under 100,000 after on a stress page), a 10-minute scan
deadline and 90-day retention (D-127 to D-137, PR #19). Per-address limits need `CRAWLSPACE_TRUSTED_PROXY_HOPS` set on
Render; until then all visitors share one bucket (D-78, D-105; `docs/prds/README.md` says still open).

**8. Operator sign-in.** The Phase 4 review found a limiter race, a global lockout and a session token keyed by the
password. Fixed with one synchronous check-and-count step (40 concurrent wrong passwords: 10 compared, 30 refused),
per-address limits with an ordered slow lane under floods, and a per-process random signing key (D-76 to D-79,
PR #10). The live operator page is off (`CRAWLSPACE_OPERATOR_PASSWORD` unset).

## Testing and gates

- **CI** (`.github/workflows/ci.yml`) on every pull request and on pushes to main: `check` runs lint, typecheck,
  `npm test`, `scripts/check-migrations.sh`, build, `npm run e2e`, then a base-path build and `npm run e2e:base-path`;
  `docker` builds the image and runs `scripts/docker-smoke.sh` (D-71).
- **Invariants:** CS-01 to CS-05 plus a no-network test in `tests/invariants/` (`docs/PRD.md` §7).
- **Fixtures:** 10 synthetic sites in `fixtures/sites/`, each with `expected.json`; no change to any `expected.json`
  was allowed in PRD-02 to PRD-08 (`NEXT.md`).
- **Accessibility:** axe with zero violations on nine screens, light and dark (DR-3, `e2e/a11y.spec.ts`).
- **Latest recorded gate** (PRD-08 run, 2026-12-12, cloud sandbox): lint 0 errors, typecheck 0, 891/891 unit tests in
  48 files, build exit 0, e2e 50/50, base-path 6/6 (`NEXT.md`). Test growth over the project: 335 unit tests at the
  Phase 4 review (`NEXT.md`) to 891.
- **Independent review before merge** on every PRD build: PRD-02 1 must-fix, PRD-03 4, PRD-04 6, PRD-05 1, PRD-06 2,
  all fixed with tests (D-125, D-136, D-146, D-158, D-165).
- **Sandbox limits:** Prisma's engine download and Docker Hub pulls are refused in the cloud sandbox, so the schema
  engine is stubbed for `npm ci` and the migration check and Docker image are decided by CI only (D-26, D-71, D-99).

## What broke, and what it taught

- **CSV ids:** about 1 in 64 scan ids started with "-", and the CSV formula guard exported them as `'-…`, so ids
  matched no scan. The review missed it; CI found it (D-46).
- **A title-less moment:** an axe failure that looked like a flake was a real ~300 ms window with no page title while
  progress swapped into the report; streaming metadata was turned off (D-74, D-75, PR #8).
- **A test that failed 1 run in 16:** an operator-auth test swapped a signature's last character for "A", which
  failed whenever it already ended in "A" (252 of 4,000 runs) (D-124, PR #18).
- **A missing review file:** a closeout run stopped on its usage limit before the review it linked to; the next run
  wrote it and fixed the links (D-98).
- **Self-scan:** the product could not score itself until PRD-07 (D-167).

## Limits and not verified

- Whether Chromium's sandbox runs on Render; Render's outbound network rules, memory and disk ownership (D-73,
  `docs/DEPLOY.md` "Not verified").
- The client address Render forwards, and so per-visitor limits (D-78).
- The Render bill and the instance type (D-85).
- Whether `ANTHROPIC_API_KEY` is unset on Render ("Imported from chat", Unverified).
- The Perplexity adapter against a live call; OpenAI and Gemini adapters left out (D-179).
- A real screen reader, a real phone, Safari and Firefox (`NEXT.md`, PRD-04 and PRD-05 sections).
- Which commit Render serves now; the last recorded deploy is 046ff9c (`NEXT.md`, 2026-12-07). PRD-08 is not deployed.
- The AI crawler list (17 agents, read on the operators' own pages on 2026-12-30, D-230) ages and must be re-checked by
  hand. A2 reads robots.txt only; some operators say user-triggered fetches may not follow it.

## Sources

`README.md`, `NEXT.md`, `docs/PRD.md`, `docs/prds/README.md` (PRD-01 to PRD-08), `docs/DECISIONS.md` (D-01 to
D-188 and "Imported from chat"), `docs/DEMO.md`, `docs/DEPLOY.md`, `docs/RELEASE_NOTES.md`,
`docs/REVIEW-2026-11-20.md`, `.github/workflows/ci.yml`, `rules/weights.json`, `tests/invariants/`, PR #1 to PR #33.
