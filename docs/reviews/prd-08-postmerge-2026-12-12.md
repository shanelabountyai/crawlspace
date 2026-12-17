# PRD-08 impostor check: post-merge review, 2026-12-12

Target: PR #33 (`prd-08/impostor-check`, merge commit `575505b`, 40 files, +1880/-24), merged 2026-12-12 06:19 UTC by
the overnight run on green CI with no independent review. `main` had not moved when this review ran. Fixes are on
`fix/prd-08-review-2026-12-12` (one draft PR; Shane merges; not deployed).

## Verdict

**Do not deploy `575505b` as is.** The form offers the check to every visitor, production has no answer engine
(D-174), so every ticked scan answers "not available", and ticking the box skipped the 10-minute same-address window
(D-129), so one extra form field allowed a fresh crawl of the same third-party site on every submit.

With the fixes on this branch the code is safe to deploy **with no engine key**: the box is not offered and nothing
else in the scan changes. Before any engine key is set anywhere but Shane's Mac, the open items in section 4 need his
decisions, and the wording still needs his edit and a legal read (PRD-08 section 8).

Counts after de-duplication: **8 MUST-FIX (8 fixed)**, **20 SHOULD-FIX (9 fixed, 11 left for Shane)**, **11 NICE (not
done)**. No lens found a secret, a server-side fetch of a cited or visitor-supplied address, a score change, or a
verdict word in a user-visible sentence.

## 1. Method

Five review agents, each started fresh with no sight of the others' or the orchestrating session's reasoning, one per
lens, read-only:

1. Correctness and tests against PRD-08 requirements and acceptance.
2. Security and abuse.
3. Honesty and legal wording (not a legal opinion).
4. Data and privacy.
5. Product, UX and accessibility. **The interface was not rendered for this lens**; its findings come from code, CSS
   and computed contrast ratios.

Lenses 1, 2, 3 and 4 reproduced their main findings with throwaway scripts against the real modules (a stub engine,
no network). Then a product-owner pass by the orchestrating session, which took no part in the lens reviews:
de-duplicated, ranked, and re-read the code behind every MUST-FIX before fixing it. Each fix has a test that fails on
`575505b` (21 of the 24 new tests fail there; the other 3 pin behaviour that was already right).

Rank rules used: **MUST-FIX** = unsafe or untrue if deployed as is, or a verified defect that shows one visitor's
data to another or names a third party wrongly. **SHOULD-FIX** = real, but bounded, latent until an engine key
exists, or Shane's decision. **NICE** = polish.

## 2. MUST-FIX (all fixed)

| # | Finding | Where (at `575505b`) | Lenses | Verified | Fix |
|---|---|---|---|---|---|
| MF-1 | The same-brand cache was keyed by panel version and the brand's ASCII letters and digits only. Every brand with no Latin letters shared one entry; "Café Nord" and "Caf Nord!" shared one; a different site with the same brand name got the first site's answers, with the first visitor's spelling in the stored questions; a brand with extra text in another script primed the plain brand's entry for 24 hours | `src/server/impostor-service.ts:76-79`, `src/lib/impostor/domains.ts:40-42` | 1, 2, 4 | Reproduced by three lenses | Key is panel version + scanned registrable domain + the brand as sent (NFKC, lower case); no caching without both (D-189) |
| MF-2 | The opt-in is rendered on every form, but production has no engine, so a ticked scan can only answer "This check is not available right now" after the visitor typed a brand and domains | `src/app/components/ScanForm.tsx:73-102`, `src/app/page.tsx:29` | 3, 5 | Read | The box is rendered only when an engine is configured (D-190) |
| MF-3 | A ticked box set the same-address reuse window to 0 even with no engine: each submit re-crawled the target (up to 15 pages) | `src/server/scan-service.ts:96` | 1, 2 | Read | The window is skipped only when an engine will be asked; ticked scans are remembered apart from unticked ones (D-190) |
| MF-4 | The public JSON (`GET /api/scans/<id>`) returned the summary under the key `impostor`, directly over a named third-party host, and the report markup carried `class="impostor"` and `data-testid="impostor-first" data-host="<host>"`. Requirement 6: never "impostor" as a verdict about a named domain. The merged test excluded the key on purpose | `src/server/store.ts:39,293`, `src/app/components/ImpostorSection.tsx:14-46` | 3 | Read; JSON printed | Public key is `citedSites`; section ids, classes and test ids say `cited-` (D-194) |
| MF-5 | A run in which every question failed, or in which the answers cited nothing, showed in bold "None of the sites they cited resembled your brand…": a clean-looking result from no data | `src/lib/report/words.ts:389`, `ImpostorSection.tsx:43`, `src/lib/report/pdf.ts` | 3 | Reproduced | Two new sentences for the two empty cases, page and PDF (D-193) |
| MF-6 | "…Organization structured data (sameAs), which Crawlspace already checks." No check reads `sameAs` or which addresses are listed (C4 checks that Organization data exists; D1 that llms.txt exists and is well formed) | `src/lib/report/words.ts:417` | 3 | grep | Sentence corrected (D-193) |
| MF-7 | With no Organization data and no `og:site_name`, the brand was the title up to its first separator: "Home \| Brindlewood" gave the brand "Home". The 8 questions would be asked about "Home", and `homedepot.com`, `homeadvisor.com`, `nursinghome.org` would be listed as resembling it | `src/lib/impostor/brand.ts:20,39-42`, `classify.ts:43-47` | 1 | Reproduced | The title is used only when one of its parts matches the domain's label; else the domain label (D-191) |
| MF-8 | Only the registrable domain of the final URL was owned. A site whose home page redirects to another domain (`brand.com` to `brand.io`) had the address the visitor typed listed as "a site not on your list of domains", and the form hint "The domain you scan is always on the list" was false | `src/server/impostor-service.ts:63-70` | 1 | Read; classification reproduced | The entered address's domain is owned too (D-189) |

## 3. SHOULD-FIX, fixed (cheap)

| # | Finding | Where | Lenses | Fix |
|---|---|---|---|---|
| SF-1 | A listed page on a shared hosting site was named as the hosting site ("sites.google.com: a site not on your list…"), two different pages merged into "1 cited site", and `counts` could disagree with the listed total | `classify.ts:93-105` | 1, 3 | Such a page is keyed, counted and named as host + path (D-192) |
| SF-2 | `javascript://brand.com/…` and `ftp://brand.com/` classified as "owned" | `domains.ts:17-19` | 2 | Only http and https URLs have a host |
| SF-3 | Two trailing dots (`brand.com..`) turned the owned site into a look-alike | `domains.ts:19` | 1 | All trailing dots stripped |
| SF-4 | Brand accepted NUL, bidi overrides and zero-width characters, which then went into the prompt, the page and the row | `brand.ts:11-16` | 2 | Control, format, private-use and unassigned characters removed |
| SF-5 | A panel with 7 of 8 failed answers was cached for 24 hours | `impostor-service.ts:89` | 1 | Cached only when every question was answered |
| SF-6 | An operator rerun copied stored answers into a new scan, restarting the 90-day clock (D-131) without limit | `rerun/route.ts:19-20`, `impostor-service.ts:53` | 4 | A rerun does not copy answers collected 90 days ago or more (D-189) |
| SF-7 | In a browser without `:has`, the two optional fields could never be shown | `globals.css:292-293` | 5 | Rule inverted: hidden only where `:has` is understood |
| SF-8 | A long unbroken brand or domain list could overflow the section heading and meta line at 320 px (suspected; not rendered) | `globals.css` | 5 | `overflow-wrap: anywhere` on both |
| SF-9 | Test gaps: no test that retention empties the record; score equality asserted only in the "unavailable" state; the verdict-word test covered three words, rendered text only | tests | 1, 3, 4, 5 | Added: retention, score/scorecard/fix-list equality with recorded answers, a 13-word pattern over every fixed sentence and over the section's markup |

## 4. SHOULD-FIX, not fixed, and why

| # | Finding | Where | Lenses | Why not fixed here |
|---|---|---|---|---|
| N-1 | Wording gaps: the finished state never says the section is separate from the score; nothing says the check adds up to about 2 minutes (D-181) while the page says "under a minute"; no disclosure that the brand name goes to an outside AI service, that answers are stored for 90 days and that the report is visible to anyone with the link; the caveat does not say the list is automatic and by spelling only; the "abuse review" step rests only on "not yours" and is wrong for shared hosts; "AI assistants" is plural with one engine; the form hint says "any cited site that is not on your list" though only resembling ones are listed; quoted answers are not marked as unchecked | `src/lib/report/words.ts` | 3, 4, 5 | Wording is Shane's before deploy. Proposed text is in section 6; none applied |
| N-2 | Caps are hourly and in memory: 50 checks × 8 questions = 400 engine calls an hour, every hour, reset by a restart; ten addresses can use the whole hourly total; with `CRAWLSPACE_TRUSTED_PROXY_HOPS` unset one visitor is everyone | `limits.ts:122-128`, `impostor-service.ts:83-86` | 2 | D-175 is Shane's number. A daily or monthly ceiling, persisted, needs his decision before any key is set |
| N-3 | Classifier rules: a full owned domain used as leading labels of another domain (`brand.com.evil.example`) is not listed (D-180 narrowed requirement 5); IDN homoglyphs are not detected; edit distance 1 from 5 letters lists dictionary neighbours (`apple`/`apply`) | `classify.ts:36-52` | 1, 2 | Each trades wrong listings against misses on real third parties; D-180's numbers are Shane's to change |
| N-4 | Field errors: three specific domain errors collapse into one sentence, attached to the URL field; without JavaScript the redirect drops the tick and the values | `ScanForm.tsx`, `api/scans/route.ts:37-39` | 5 | Medium UI change with new error codes and copy; wants a rendered review |
| N-5 | A site scanned on a shared host makes the whole host owned (`sites.google.com/view/x` → `google.com`); extra domains accept `google.com`, `hello.world`, `a@brand.com` | `impostor-service.ts:69`, `domains.ts` | 1, 2 | Affects only that visitor's own report; the right rule (own host + path) touches PRD-07 scope handling |
| N-6 | `askPanel` has no budget of its own: an engine that never settles holds the serial scan queue until the scan deadline, and the scan then fails although its score was ready; failed calls still use the visitor's cap | `run.ts:28-39`, `scan-service.ts:191-198` | 1, 2 | Latent until a live engine; the live adapter has its own 15 s abort. Needs a design call on the check's budget |
| N-7 | Live adapter: unbounded response body, redirects followed; request and response shape never checked against a live call (D-179) | `answer-engines.ts:48-55` | 2 | Not callable here; Shane's Mac run is the check |
| N-8 | The brand (typed, or read from the scanned site) goes verbatim into the engine's question: 100 characters is enough for an instruction | `panel.ts:37` | 1, 2 | SF-4 removes invisible characters only. Restricting to Latin letters would refuse real non-Latin brands; Shane's call |
| N-9 | The PDF pointer is plain text with no link and sits after the gate it points to; PDF sub-headings can strand at a page end; non-Latin text prints as "?" | `ImpostorSection.tsx:85`, `pdf.ts` | 5 | Layout and copy; wants a rendered review |
| N-10 | The form field, POST key and checkbox id are still named `impostor` | `ScanForm.tsx:76`, `api/scans/route.ts` | 3 | Not next to any named third party, and renaming changes the public POST contract (D-194) |
| N-11 | The typed brand and extra domains are stored and shown on the shareable page even when the check is "not available" | `impostor-service.ts:70-74` | 4 | With MF-2 only direct API callers reach this state; belongs with the disclosure wording (N-1) |

## 5. NICE (not done)

Dates not in `<time>`; the fieldset legend repeats the checkbox label; checkbox drawn 24 × 44 px; no
`autoCapitalize`/`inputMode` on the domains field; test domains `brindlewood.co.uk`, `.de`, `.fr` and
`brindlewood-login.netlify.app` are not on reserved names; the panel file's note says "third-party research" without
naming Scrunch; a comment in `types.ts` says rule labels are behind "Details"; expired cache entries are swept only on
insert; D-179's statement about Perplexity's Sonar API ending is from an unverified copy of the docs;
`PERPLEXITY_API_KEY` and the check's cap are not in `docs/DEPLOY.md`; no base-path e2e case for the opt-in.

## 6. Proposed wording (not applied; Shane's to edit, with the legal read)

Applied in this PR, as corrections of fact only (D-193): two new sentences for runs with nothing to compare, and the
`sameAs` sentence. Everything below is a proposal.

| String (`IMPOSTOR_TEXT` / `IMPOSTOR_FORM_TEXT`) | Now | Proposed |
|---|---|---|
| new, under the heading in every state | none | "This is separate from your agent-readiness score and does not change it." |
| `optInHint` | "Optional. We ask AI assistants 8 questions customers ask about your brand, such as how to get a refund or log in, and list any cited site that is not on your list of domains." | "Optional. We send 8 common customer questions about your brand, such as how to get a refund or log in, to an AI answer service, and list any site it cites whose address resembles your brand but is not on your list of domains. Your brand name is sent to that service; nothing else about you is. This adds up to about 2 minutes. The answers are kept with your report for 90 days, and anyone with the report's link can see the brand name and domains you entered." |
| `caveat` | "We did not visit these sites or check who owns them. Some may be yours, a partner's or a reseller's. Answers change from run to run, and an assistant's API may answer differently from its app, so this is one sample." | "This list is made automatically by comparing the spelling of each cited address with your brand name and your domains. We did not visit these sites, check who owns them, or check what the assistant said about them. A site listed here may be yours, a partner's, a reseller's, a fan or review site, or an unrelated business with a similar name. Being listed says nothing about who runs a site or why. Answers change from run to run, and an assistant's API may answer differently from its app, so this is one sample from the date shown." |
| `todo[1]` | "If it is not yours, ask your registrar, or the registrar of that domain, for an abuse review." | "If it is not yours, open it carefully and see what it says. If it presents itself as your company and is not, you can report it to the company that hosts it or to that domain's registrar; they decide what happens. We have not checked the site, so we cannot tell you whether a report is warranted." |
| `noneFlagged` | "None of the sites they cited resembled your brand or your domains without being on your list." | "In this run, none of the cited sites had an address resembling your brand or your domains, apart from those on your list. This is one sample, and it does not show that no such site exists." |
| new, after the brand line | none | "The brand name and the list of domains were given by the person who ran this scan. Crawlspace did not check that they own them." |
| `heading`, `optIn`, `reused` | "What AI assistants cite for …" | Singular when one engine ran: "What an AI answer engine cites for …" |
| `clip` | "From the answer" | "What the assistant answered (quoted as received; not checked by Crawlspace)" |
| `rule["free-hosting-path"]` | "it is a page on a free hosting site whose address names your brand" | "it is a page on a service where anyone can publish, and the page address names your brand" |
| `notAvailable` | "This check is not available right now: …" | Drop "right now" (it is not temporary while no key is set) |

## 7. Found clean

- **No server-side fetch** of visitor domains, the brand or any cited URL; the one new `fetch` is to a constant
  Perplexity endpoint, pinned by `tests/unit/single-path.test.ts`. Userinfo, backslash, port and IP tricks do not
  classify as owned.
- **The opt-in gates the calls.** Unticked, no request is built from either the JSON or the form post; ticked with no
  key, the service returns before the cache, the caps and any engine. The operator rerun never reaches engine code.
- **No injection sink.** No `dangerouslySetInnerHTML`, no `href` built from engine data; hosts and URLs render as text
  in `<code>`; the PDF uses `drawText` only, with no link annotations.
- **The score is untouched.** The check runs after the scorecard and fix list are final and writes only a field in the
  crawl JSON; no check, weight, band or `expected.json` is in the diff. Now also asserted with recorded answers (SF-9).
- **What leaves the server** to the engine is the question with the brand name and nothing else (no URL, IP, email or
  extra domains). **HubSpot and the consent text are not in the diff.**
- **Public view** holds the count and the first listed host with one piece of evidence; the full log is only in the
  gated PDF. Stored sizes are bounded before writing. Retention empties the record with the report.
- **No invented numbers.** The Scrunch figure (about 17% of Fortune 500) appears only in docs, each time attributed to
  Scrunch as a vendor source; the other figures are only in PRD-08's evidence table, attributed. No cost claim.
- **Fixtures** use an invented brand and reserved `.test` / `.example` names.
- **Key handling:** read from the environment, sent only in the Authorization header, never logged or stored; errors
  carry the HTTP status only. `tldts` is pinned exactly at 7.6.0 with its one dependency.
- **Accessibility by inspection:** labels and descriptions are associated, the hidden fields are out of the tab order,
  headings nest correctly, and every computed text contrast pair passes 4.5:1 in both themes.

## 8. Not reviewed, not verified

- No live engine call: the Perplexity adapter's request and response shape, real response sizes, and the vendor's
  terms on storing and showing answers are unverified (as D-179 and NEXT.md say).
- No legal conclusion. The wording needs a lawyer's read before deploy.
- The interface was not rendered for the UX lens; no screen reader, no browser without `:has`, no generated PDF was
  looked at by a person. The e2e suite (with axe on the section) did run in the gate.
- Production settings (Render environment, `CRAWLSPACE_TRUSTED_PROXY_HOPS`, the Cloudflare Worker) were not read.
- Whether "Brindlewood" or the non-reserved test domains belong to a real party (no network).
