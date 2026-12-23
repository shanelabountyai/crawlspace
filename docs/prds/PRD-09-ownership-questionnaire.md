# PRD-09 — Ownership questionnaire (the people half of the Agent-Readiness Diagnostic)

Status: **Built behind a flag that is off by default** (2026-12-15, scheduled overnight run, branch
`prd-09/ownership-questionnaire`, D-200 to D-211). Not deployed. With `CRAWLSPACE_OWNERSHIP_ENABLED` unset, production
behaves exactly as before (section 11). **Every sentence in quotes, every question and every band name is DRAFT for
Shane to edit** before he sets the flag. Section 14 lists the decisions for Shane, each with the default that was built.

Source: Shane's Agent-Readiness Diagnostic choices (Oct 27 and Nov 21 2026), relayed in the run's prompt: the
diagnostic has two halves in one combined report, an ownership questionnaire (who owns agent readiness: people, process,
accountability) and the URL agent-view check, which Crawlspace already is; 60 % ownership, 40 % technical for the
combined band; band shown free, email unlocks the full report; leads go to HubSpot; Lab Intelligence branded; the
/100 score, checks, weights, letter grades and every `expected.json` unchanged; no AI model calls for the
questionnaire; optional, and a scan without it behaves exactly as today.

## 1. Problem

Crawlspace measures what an AI agent sees on a site. It says nothing about whether anyone in the visitor's company
owns that: who is responsible, what routine keeps it right, and who answers for it. Shane chose to make the diagnostic
two halves with ownership weighted higher (60/40); the reasoning that a site can score well today and slip at the next
redesign if nobody owns it is his framing, not a measured finding.

No number in this PRD describes the market or other companies. Every number below is either a rule chosen here
(DRAFT, Shane's to change) or the output of the scoring code on an invented set of answers.

## 2. Who it is for

- **Visitors** who scan their site: marketing, web and digital leads at the companies Lab Intelligence works with. They
  get a second, people-side result next to the score from ten multiple-choice questions, without a sales call.
- **Shane**, as a lead source: the band and the answers say where a company is stuck (no owner, no routine, no
  measure), which is a better opening for a conversation than a crawl score alone.

## 3. Goal and what must not change

After a scan, a visitor who chose to answer sees one **combined band** (60 % their ownership answers, 40 % this
scan's agent-readiness score), both halves, and a pointer to the PDF, which lists every answer with a next step.

Must not change: the /100 score, every check, weight and letter grade, every fixture's `expected.json`, the PDF and
report for a scan without answers, the HubSpot body for a lead without answers, and anything at all while the flag is
off. No model call: the questionnaire is scored by fixed rules.

## 4. The questions

Ten questions, three areas. Each answer option describes something the team does or does not do (behaviour, not
opinion), in order from 0 to 3 points. Source of truth: `src/lib/ownership/questionnaire.ts`. **DRAFT wording.**

| # | Id | Area | Question | 0 | 1 | 2 | 3 |
|---|---|---|---|---|---|---|---|
| 1 | `owner` | People | Who looks after how AI assistants and agents read and use your website? | No one has been asked to | Someone does when it comes up, on top of other work | A named person has it as part of their role | A named person has it in their written goals or job description |
| 2 | `sponsor` | People | When a decision about AI agents and your site needs budget or a trade-off, who makes it? | It has not come up, or no one would know who | Whoever raises it pushes it through informally | A named leader, case by case | A named leader with a standing budget or remit for it |
| 3 | `teams` | People | In the last three months, which teams have worked together on how AI agents use your site? | None | One team on its own | Two teams, for example marketing and web | Marketing, web and at least one of legal, support or commerce |
| 4 | `skills` | People | What has your team done to learn how AI agents read websites (robots.txt rules for AI crawlers, structured data, llms.txt)? | Nothing yet | Someone has read about it | Someone has changed the site because of it | It is in a shared guide or in onboarding |
| 5 | `review` | Process | How often does someone check how AI assistants describe or cite your brand? | Never | Once, or when something went wrong | A few times a year | On a set schedule, monthly or more often |
| 6 | `release` | Process | When the site changes (a redesign, a new checkout, a new CMS), is agent access checked before release? | No release checklist mentions it | Someone remembers sometimes | It is on the checklist for big releases | It is on every release checklist and someone signs it off |
| 7 | `crawlers` | Process | Is there a decision on which AI crawlers may read your site? | No one has looked at robots.txt for this | robots.txt was changed, but the reason was not written down | The decision is written down | It is written down, with an owner and a date to review it |
| 8 | `measure` | Accountability | Do you track visits or leads that come from AI assistants? | No | We have looked once | It is in a report someone reads | It is in a regular report with a target |
| 9 | `incident` | Accountability | If an AI assistant gave customers a wrong price, a wrong policy or a link that is not yours, what would happen? | We would probably not find out | We would hear from a customer and someone would improvise | We know who would handle it | A written process with an owner covers it |
| 10 | `leadership` | Accountability | Is agent readiness reported to leadership? | Never | It has come up once | It is mentioned in updates when relevant | It is a standing item with a measure |

On the form: an unticked box, "Also answer 10 questions about who owns agent readiness on your team", with the hint
"Optional. If you tick it, the questions appear below; answer all ten. Your report then adds an ownership score and,
when the scan has a score, a combined band. Your answers are kept with this report, and anyone with the report's link
can download them in the PDF. They go to Lab Intelligence's HubSpot only if you also tick that box when you download the
PDF." Ticking it shows the ten questions (CSS `:has`, so it works without JavaScript). Nothing is preselected. Ticked,
every question must be answered. With JavaScript the form names the unanswered questions before sending ("answer
ownership questions 4 and 7, or untick the box to scan without them") and moves focus to the first one; without it,
or through the API, the scan is refused with "answer every ownership question, or untick the box to scan without
them" (D-201, D-211).

## 5. Scoring rules (exact)

All arithmetic is on integers, in **tenths of a point**; `roundHalfUpDiv(a, b) = floor((2a + b) / 2b)` for a ≥ 0,
b > 0 (`src/lib/ownership/score.ts`).

1. Each answer is worth its option index: 0, 1, 2 or 3 points. All ten questions weigh the same (D-201).
2. Ownership points P = the sum, 0 to 30. **Ownership score** O (tenths) = `roundHalfUpDiv(P × 1000, 30)`, shown with
   one decimal (O / 10).
3. Area scores (PDF only) use the same rule within the area: People out of 12, Process out of 9, Accountability out of 9.
4. Technical score T (tenths) = the scan's existing overall /100 score × 10, rounded to the nearest integer. It is
   only read. If the scan has no overall score (no check applied to the site), there is **no combined band** (rule 6).
5. **Combined score** C (tenths) = `roundHalfUpDiv(60 × O + 40 × T, 100)`.
6. **Bands**, the same scale for the ownership score and the combined score (D-203, DRAFT): **Strong** C ≥ 75.0;
   **Developing** 50.0 ≤ C < 75.0; **Early** 25.0 ≤ C < 50.0; **Not started** C < 25.0. Floors are inclusive.
7. Scores are computed on read from the stored answers and the stored /100 score (as PRD-08's classifier, D-177). A
   stored answer set of another questionnaire version reads as "not answered".

## 6. Worked examples (computed by the code, pinned by tests)

Every number in this table was printed by `src/lib/ownership/score.ts` on 2026-12-15 and is asserted in
`tests/unit/ownership-score.test.ts` ("worked examples (PRD-09 section 6)"); the PRD and the code cannot drift apart.
The answer sets and the technical scores are invented inputs.

| # | Answers (questions 1 to 10) | P | Ownership | Areas (People / Process / Accountability) | Technical | Combined | Band |
|---|---|---|---|---|---|---|---|
| W1 | 0,0,0,0,0,0,0,0,0,0 | 0 | 0.0 Not started | 0.0 / 0.0 / 0.0 | 65.1 | 26.0 | Early |
| W2 | 3,3,3,3,3,3,3,3,3,3 | 30 | 100.0 Strong | 100.0 / 100.0 / 100.0 | 34.1 | 73.6 | Developing |
| W3 | 2,1,1,0,2,1,0,1,0,1 | 9 | 30.0 Early | 33.3 / 33.3 / 22.2 | 100.0 | 58.0 | Developing |
| W4 | 3,2,2,1,2,2,1,2,1,1 | 17 | 56.7 Developing | 66.7 / 55.6 / 44.4 | 65.1 | 60.1 | Developing |
| W5 | 1,0,0,1,0,0,1,0,0,0 | 3 | 10.0 Not started | 16.7 / 11.1 / 0.0 | 100.0 | 46.0 | Early |
| W6 | 3,3,2,3,3,2,3,2,2,2 | 25 | 83.3 Strong | 91.7 / 88.9 / 66.7 | 58.7 | 73.5 | Developing |
| W7 | 2,2,2,2,2,2,2,2,2,2 | 20 | 66.7 Developing | 66.7 / 66.7 / 66.7 | none | none | (no combined band) |
| W8 | 3,3,3,3,2,2,2,2,2,2 | 24 | 80.0 Strong | 100.0 / 66.7 / 66.7 | 67.5 / 67.3 | 75.0 / 74.9 | Strong / Developing |

Reading the combined rule on W4: O = round(17 × 1000 / 30) = 567; T = 651; C = round((60 × 567 + 40 × 651) / 100) =
round(600.6) = 601 → 60.1, Developing. W6 shows the half-up step (734.6 → 735), W8 the inclusive floor. W5 shows the
weighting doing its job: a perfect site cannot carry a team that owns almost nothing past Early. Every column,
including the area scores, is pinned for all eight rows.

## 7. The combined band on the report and in the PDF

**Free (report page and the public JSON view, `report.ownership`)**, only when answered and the flag is on, right
after the score card: heading "Agent-readiness diagnostic"; "Two halves in one band: your answers about who owns agent
readiness count 60%, and this site's agent-readiness score counts 40%."; "Combined band: Developing, Combined 60.1 / 100";
"Ownership (your answers) 56.7 / 100, Developing, counts 60%"; "Agent-readiness score (this scan) 65.1 / 100, counts
40%"; the caveat "The band sums up your own answers and this one scan. It is not a benchmark against other companies,
and nobody checked the answers. The agent-readiness score above does not change with your answers."; and "The PDF lists
each of your answers by area, with the answer one step up the list for each." With no technical score the intro and
the weights are left out and the section says: "No check applied to this site, so there is no agent-readiness score to
combine and no combined band. Your ownership score is shown on its own."

**Behind the existing email gate (the PDF)**: a "Who owns agent readiness" section after the score box with the same
band and halves, the score by area, then each question with "Your answer:" and "One step up the list:" (the next option on the
same list, or "This is the highest answer on the list."). It is labelled as the next option, not as advice, because for
some questions the next option is not something anyone would recommend (review, D-211). The per-question answers are never on the page or in the
public JSON (as PRD-08 requirement 11, D-183).

All of this copy is **DRAFT for Shane** (`OWNERSHIP_FORM_TEXT`, `OWNERSHIP_TEXT` in `src/lib/report/words.ts`, the
questions in `src/lib/ownership/questionnaire.ts`).

## 8. The gate (promise only what the app does)

The gate itself does not change (D-35, D-38): email only, the PDF downloads at once, the on-screen report stays free.
When the scan has answers, the gate's paragraph gains one sentence, "It also lists each of your ownership answers, with
the answer one step up the list.", which the PDF does (tested by reading the PDF's text: every question, ten "Your
answer:" lines and ten "One step up the list:" lines). Without answers the paragraph is byte-for-byte what it was.
Nothing is emailed. The existing HubSpot consent box (PRD-03 requirement 5, D-132) still decides whether anything goes
to HubSpot, but when the report has answers its label says what the tick now sends: "Also add my email, with this
report's scores and my ownership answers, to Lab Intelligence's contact list in HubSpot. Optional: the PDF downloads
either way." (review MF-1, D-211). Without answers the label is unchanged.

The flag: `CRAWLSPACE_OWNERSHIP_ENABLED`. Unset or anything but `1`: no questionnaire on any form, the scan route
ignores ownership fields, no section on the report, public JSON or PDF, and the HubSpot body is unchanged. Read at run
time, like `CRAWLSPACE_HUBSPOT_ENABLED`, so setting it needs a restart, not a rebuild. Its name is in `README.md` and
`docs/DEPLOY.md`; no value is set anywhere, and `render.yaml` is untouched.

## 9. HubSpot fields, by internal property name

Sent only when all hold: `CRAWLSPACE_HUBSPOT_ENABLED=1`, the visitor ticked the consent box on the gate,
`CRAWLSPACE_OWNERSHIP_ENABLED=1`, and the scan has answers. They are appended after the existing `email` field in the
same Forms API submission (`objectTypeId` `0-1`, contact), as text:

| Property (internal name) | Value | Example (W4, technical 65.1) |
|---|---|---|
| `crawlspace_ownership_score` | ownership score, one decimal | `56.7` |
| `crawlspace_ownership_band` | `strong`, `developing`, `early` or `not-started` | `developing` |
| `crawlspace_technical_score` | the scan's /100 score, one decimal (left out when there is none) | `65.1` |
| `crawlspace_combined_score` | combined score, one decimal (left out when there is none) | `60.1` |
| `crawlspace_combined_band` | as the ownership band (left out when there is none) | `developing` |
| `crawlspace_ownership_answers` | `v<version>;id=answer;…` | `v1;owner=3;sponsor=2;teams=2;skills=1;review=2;release=2;crawlers=1;measure=2;incident=1;leadership=1` |

The example column was printed by `hubspotOwnershipFields` and is asserted in the same test file. **Not verified:**
whether HubSpot accepts a field that is not on the form or not a contact property; Shane creates the six properties
and adds them to the form before setting both flags (section 14, decision 6). A HubSpot failure never blocks the PDF
(D-36). No HubSpot account was called by this run; tests use a mocked HTTP function.

## 10. Privacy and retention (PRD-03's rules)

- The questionnaire asks no name, email or free text; the answers describe a team's habits. Stored with a lead's email,
  or sent to HubSpot as contact properties, they become part of that contact's record. Not reviewed by counsel; Shane's
  call before turning the flag on.
- Anyone with the report's link can enter any email at the gate and download the PDF with every answer (the gate does
  not verify who downloads, D-38); the form hint says so. With HubSpot on, the answers go onto the record of whoever
  ticks the consent box, who may be a colleague the link was forwarded to, not the person who answered (D-211).
- Stored **with the scan row only**: inside the report's `crawl` JSON under `ownership` (version and answers, nothing
  else), the D-182 pattern, so **no migration**. Removed from the crawl summary before any view is served.
- Retention: emptied with the rest of the report after 90 days (D-131); the scan row, its score columns and leads are
  kept as before. A failed scan stores no report, so its answers are not kept. Copies already sent to HubSpot are not
  reached by this retention.
- Same-address reuse (D-129): an answered submit is never handed an unanswered scan or another set of answers; two
  submits of the same address with identical answers inside the window get the same scan.
- The operator's rerun keeps the original answers (they describe the team, not the site) and asks nothing again; the
  new scan's 90 days start at the rerun. With the flag off, a rerun drops them.
- Shown only behind the flag; with the flag off, stored answers are neither shown nor served nor sent. They stay in
  the database until retention empties them, so turning the flag back on within 90 days shows them again.
- Varying the answers gives a new scan inside the same-address window, so a visitor can re-crawl a site that way;
  the per-client and total hourly limits still cap it (the same exposure as `/?x=1` variants, D-129, D-136 S1).

## 11. Non-goals

- No AI model, live or recorded, for the questionnaire. No free-text answers.
- No change to the /100 score, any check, weight, letter grade, D-34 band or `expected.json`.
- No benchmark, percentile or comparison with other companies; no claim about what any band predicts.
- No account, no saved profile across scans, no emailed report, no double opt-in.
- No operator-page column for the answers (section 14, decision 8).
- No claim about, or integration with, any other vendor's tool.

## 12. Acceptance tests

| # | Check | Test |
|---|---|---|
| 1 | Flag off: the form offers no questionnaire, with and without JavaScript | `e2e/ownership-off.spec.ts` (default suite, flag unset); `tests/unit/ownership-ui.test.ts` |
| 2 | Flag off: answers sent to the API are ignored; report and JSON have no `ownership` | `e2e/ownership-off.spec.ts`; `tests/server/ownership.test.ts` |
| 3 | Flag off: the HubSpot body and the PDF of an answered scan are what they were | `tests/server/ownership.test.ts` |
| 4 | The existing unit, e2e and base-path suites pass unchanged with the flag unset | `npm test`, `npm run e2e`, `npm run e2e:base-path` |
| 5 | The eight worked examples and the HubSpot example equal section 6 and 9 | `tests/unit/ownership-score.test.ts` |
| 6 | Answered: score, checks and categories equal the same site unanswered | `tests/server/ownership.test.ts`; `e2e/ownership.spec.ts` |
| 7 | Answered: the page shows the band and both halves, no per-question answer; the PDF lists every question | `e2e/ownership.spec.ts`; `tests/server/ownership.test.ts` |
| 8 | Ticked but incomplete: refused with the fixed sentence, no scan | `e2e/ownership.spec.ts`; `tests/server/ownership.test.ts` |
| 9 | Works without JavaScript; axe (WCAG 2.1 A/AA) on the questionnaire and the section | `e2e/ownership.spec.ts` (`npm run e2e:ownership`, flag on) |
| 10 | Retention empties the answers; reuse never mixes answer sets | `tests/server/ownership.test.ts` |

## 13. Risks

- **Self-report.** The answers are the visitor's own and unchecked; the page says so.
- **Bands read as a verdict.** The floors are a rule chosen here, not a measured threshold; the page says it is not a
  benchmark.
- **HubSpot form shape** (section 9) is unverified against Shane's portal.
- **Copy** is DRAFT; Shane edits before the flag goes on.

## 14. Decisions for Shane (each built on its default)

1. **Band names and floors.** Default: Strong ≥ 75, Developing ≥ 50, Early ≥ 25, Not started below, the same scale for
   ownership and combined (D-203). Change in `BAND_FLOORS_TENTHS` and `OWNERSHIP_TEXT.band`; the worked examples'
   tests then need new hand-checked values.
2. **The ten questions and their options.** Default: as section 4 (D-201). Change in `questionnaire.ts` and bump
   `OWNERSHIP_VERSION` if a meaning changes.
3. **Equal weights, every question required, no "don't know".** Default: yes (D-201). Alternatives: weight
   accountability higher; allow "not sure" as 0 points.
4. **Where the questionnaire is offered.** Default: an opt-in on the scan form, answered with the scan (D-200).
   Alternative: a step on the report page after the scan.
5. **Free versus gated.** Default: band and both halves free, per-question answers and next steps in the PDF (D-206).
6. **HubSpot properties.** Default: the six internal names in section 9, sent as text (D-207). You: create them as
   contact properties, add them to the form, then set both flags.
7. **Retention.** Default: the same 90 days as the report (D-204).
8. **Operator page.** Default: nothing new shown there. Alternative: a band column.
9. **Should a weak half cap the band?** Default: no, the 60/40 rule alone (W5 already keeps a strong site with a weak
   team at Early). Alternative: no band above Developing while either half is below 50.
10. **Rerun keeps the answers.** Default: yes (D-208).
11. **Turning it on.** Default: off. You: approve the copy, decide 1 to 6, then set `CRAWLSPACE_OWNERSHIP_ENABLED=1` on
    Render and restart.
