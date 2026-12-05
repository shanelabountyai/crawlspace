# PRD-07 — Path-scoped scans

Status: **Built** (2026-12-05, local session, branch `docs/prd-07-path-scoped-scans`; build choices D-169). Not deployed. Was Proposed (2026-12-05). Source: Shane's live self-scan for PRD-06 requirement 6 failed; his
choice is to build this rather than record the limit (D-167). **Scoring-adjacent:** it changes which page is the home
page for some scans, Shane answered section 7 on 2026-12-05 (D-168), so it is ready to build.

## 1. Problem and evidence

| ID | Finding | Evidence | Status |
|---|---|---|---|
| PS-1 | Crawlspace cannot scan itself. It is served under `/agent-readiness`, and every scan starts at the host root (PRD-02 requirement 4, Decision 3b) | live, 2026-12-05: `https://crawlspace.onrender.com/agent-readiness` → "Not scanned. The home page answered with an error (HTTP 404)… the home page https://crawlspace.onrender.com/ answered HTTP 404; not scanning." `src/lib/crawl/crawl.ts:62-64`, `:151-153` | Verified |
| PS-2 | The same holds for any app served under a path of another site: `assess.labintelligence.co/agent-readiness` scores the readiness quiz at the root instead (70.7 on 2026-12-05), with a deep-link note saying so | `src/lib/report/words.ts:48`; scan of assess.labintelligence.co, D-166 | Verified |
| PS-3 | PRD-06 requirement 6 (Crawlspace's own live score in `docs/DEMO.md`) cannot be met until PS-1 is fixed | `docs/DEMO.md` stop 4 | Verified |

Starting at the root was not a mistake: it fixed UX-1, where a pasted deep link or 404 path was scored as the home page
(walledshop `/nope-404-page` 58.7 vs 65.1 for `/`). Whatever this PRD builds must not bring that back.

## 2. Who it affects

Shane in the demo (stop 4). Visitors whose product lives under a path (`example.com/shop`, `example.com/app`), who now
get either a refusal or a score for a different app.

## 3. Goal

A site served under a path can be scored as its own site, with the path's page as the home page, while a deep link or
a wrong path on an ordinary site is still scored from the root, as today.

## 4. Scope

In: `src/lib/crawl/crawl.ts`, `discover.ts` (link and key-page scope), the snapshot (a `scope` field), the deep-link
note and a new path-scope note in `words.ts`, `Report.tsx`, the PDF, a fixture site, `docs/DEMO.md` stop 4.
Out: check logic, weights, D-34 bands, CS-01..CS-05, the robots.txt parser, rate limits, schema (unless the scope
cannot live in the stored snapshot JSON; then a migration, called out in the PR).

## 5. Requirements (Shane's answers, D-168)

1. **Trigger.** Start at the root as today. If the root answers **404 or 410** and the entered path is not `/`, fetch
   the entered path (query and fragment dropped) as the home page instead. Any other root status behaves as today
   (a 200 root is scored; a 5xx root still stops). Every request still goes through robots.txt first (CS-02, D-125).
2. **Scope.** The scope is the entered path with a trailing slash. When the path's own page redirects, the final URL's
   path becomes the scope, and the redirect must stay on the same host.
3. **robots.txt** is always read at the host root, as crawlers do. A 404 there is a real finding (A1 partial, as on any
   site), not an error.
4. **Sitemap:** the robots.txt pointer first (it is the site's own statement), then `<origin><scope>sitemap.xml`, then
   `<origin>/sitemap.xml`; the first that answers 200 is used. **llms.txt:** `<origin><scope>llms.txt`, then
   `<origin>/llms.txt` (the llms.txt proposal allows a subpath). Path first, then root: D-168 (3). Root-scoped scans
   are unchanged.
5. **Links and key pages** come only from inside the scope (links on the home page and sitemap URLs under the scope).
6. **Report:** a note in place of the deep-link note: "The root of {host} answered {status}, so this report treats
   {scope} as the site's home page." The h1 shows host plus scope. The PDF says the same.
7. **Snapshot** records the scope (`/` for every scan today), so a stored scan re-scores the same way (CS-01). A
   snapshot without the field reads as `/`.
8. **Fixture:** a new site `subpathapp` (root 404; app under `/app/` with its own sitemap and llms.txt) with an
   `expected.json`; an e2e scan of it. A walledshop-style deep link (`/nope-404-page` on a 200 root) still scores the
   root.
9. **No existing fixture's score, status or `expected.json` changes**; no existing test deleted or weakened.
10. **DEMO.md stop 4:** after deploy, Shane scans `https://crawlspace.onrender.com/agent-readiness` and the score goes
    in as verified live (closes PRD-06 requirement 6).

## 6. Acceptance

- `crawlSite("https://host/app")` on `subpathapp` scores `/app/` as home; the snapshot's scope is `/app/`.
- On a host whose root answers 200, any entered path still yields home `/` and the deep-link note (UX-1 regression test).
- Root 5xx with a path still stops ("did not finish"), unchanged.
- A1 on `subpathapp` is partial (root robots.txt 404); A3 and D1 pass from the scoped files.
- All fixtures equal their `expected.json`; CS-01..CS-05 tests green; unit, e2e and base-path suites green.

## 7. Questions for Shane: answered 2026-12-05 (D-168): 1 (a), 2 (a), 3 (b)

1. **Trigger:** (a) automatic, only when the root answers 404/410 *(recommended: fixes the self-scan with no new UI,
   and an ordinary site's deep links are untouched)*; (b) an explicit "this site lives under a path" option on the
   form (also covers `assess.labintelligence.co/agent-readiness`, where the root is 200, but adds a control most
   visitors never need); (c) both.
2. **Deep path on a 404 root** (`host/app/pricing` when the app lives at `/app/`): (a) the scope is the path as entered
   *(recommended: simplest and predictable; the note tells the visitor what was scored)*; (b) walk up to the shortest
   path that answers 200 (more requests, guesswork).
3. **Sitemap and llms.txt:** (a) root first, then the scope *(recommended)*; (b) scope first.

## 8. Risks

- Re-opening UX-1 if the trigger is too wide. Requirement 1 and the regression test in section 6 guard it.
- A host that answers 404 at the root for bots only would now be scored at the entered path. Recorded, not guarded.
