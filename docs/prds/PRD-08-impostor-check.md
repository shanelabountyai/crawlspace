# PRD-08 — Impostor check (AI answers citing look-alike sites)

Status: **Built** (2026-12-12, scheduled overnight run, branch `prd-08/impostor-check`, D-176 to D-188). Not deployed. Built on recorded answers only; one live adapter (Perplexity, env-gated, never called here, D-179); OpenAI and Gemini adapters left out (D-179). The wording is proposed for Shane to edit, and a legal read is advised before deploy. Proposed 2026-12-09, chat session (D-173). Nothing else in this PRD was changed by the build. Post-merge review 2026-12-12: `docs/reviews/prd-08-postmerge-2026-12-12.md` (8 must-fix items fixed on `fix/prd-08-review-2026-12-12`, D-189 to D-195; requirement 8's "which Crawlspace already checks" is not true of `sameAs` and the product text no longer says it).

Source: Shane heard at a Scrunch (now Sitecore) webinar on 2026-12-09
that AI assistants cite impostor sites for about 17% of Fortune 500 companies, and asked if there was a tool in it. His calls in chat:
**serve regional and mid-market brands first, and build it as a lead-gen add-on to Crawlspace** (D-173).
Section 7 questions 1 to 4 answered 2026-12-09 (D-174): recorded answers and Mac-only live runs, a separate section with no score change, an opt-in box, no DNS sweep in v1. Question 5 answered 2026-12-11 (D-175): 8 prompts, the PDF gate's caps, a 24-hour cache. Ready to build.

## 1. Problem and evidence

All figures below are third-party research, mostly from vendors. Quote them only with the source named (D-33, D-85: no
unsourced numbers in the product or the docs).

| ID | Finding | Evidence | Status |
|---|---|---|---|
| IM-1 | Scrunch found confirmed impostor sites in AI answers about roughly 17% of Fortune 500 companies (83 brands) | Scrunch study, Nov 2026, as reported by [UD](https://www.ud.hk/en-US/resources/ai/ai-impostor-brand-websites-2026-12-04) and [Influencers-Time](https://www.influencers-time.com/fake-brand-sites-need-an-impostor-audit-before-launch/). Scrunch sells AI-visibility monitoring and is now a Sitecore company ([Everything PR](https://everything-pr.com/sitecore-acquires-scrunch-ai)) | Reported, vendor source |
| IM-2 | About 1 in 1,250 AI answers with sources cited an impostor; about 3 in 4 of those presented it as the brand's own site, and 0.3% warned the user | Scrunch, via UD (above) | Reported, vendor source |
| IM-3 | Refund and cancellation questions cited impostors about 7.5× as often as product comparisons, and login or account questions about 6.3× as often | Scrunch, via UD and Influencers-Time | Reported, vendor source |
| IM-4 | Only 2.2% of AI-cited impostors were on Google's first page, against 40.9% of other AI-cited sources, so SEO tools do not see them | Scrunch, via UD | Reported, vendor source |
| IM-5 | Smaller and regional brands are more exposed. Podqi: regional-brand questions had the highest risky-result rate (16%). Netcraft: 34% of the login URLs an LLM gave for 50 brands were not brand-owned, and smaller brands were hallucinated more | UD (Podqi); [Netcraft](https://www.netcraft.com/blog/large-language-models-are-falling-for-phishing-scams) | Reported; Netcraft is a security vendor |
| IM-6 | Enterprise brands already have vendors for this (Scrunch inside Sitecore; Netcraft for takedowns). Scrunch reports 500+ brand and agency customers | Everything PR (above); [Dark Reading](https://www.darkreading.com/cyber-risk/seo-llms-fall-prey-phishing-scams) | Reported |

None of this was measured by Crawlspace. The answers an API returns may differ from what the consumer apps show
(ChatGPT, Gemini, Perplexity), and answers vary from run to run.

## 2. Who it affects

Visitors from regional and mid-market brands (D-173), who are more exposed (IM-5) and are not who the enterprise vendors
sell to (IM-6). Shane, as a lead source: a finding here is a concrete reason to talk to Lab Intelligence.

## 3. Goal

After a scan, a visitor can see whether AI assistants, asked the questions customers really ask (refunds, login, support,
where to buy), cite sites that are not theirs, with the exact prompt, assistant, date and cited URL as evidence, and what
to do about it. It must never call a site an impostor on our word alone, and it must not change the agent-readiness score
unless Shane says so (section 7, question 2).

## 4. Scope

In: a new `src/lib/impostor/` module (prompt panel, answer-engine interface, domain classifier, result type), a report
section and PDF section, the opt-in on the scan form (if chosen), snapshot storage of raw answers, recorded fixtures, tests,
limits in `src/server/limits.ts`, docs.
Out: takedowns, registrar abuse reports, fetching or rendering the suspected sites, monitoring on a schedule, any change to
checks A1–F2, weights or D-34 bands (unless question 2 says otherwise), `render.yaml`, the `Dockerfile`, Render or
Cloudflare settings and secrets.

## 5. Requirements

1. **Owned domains.** The scanned site's registrable domain is owned. The visitor may add up to 5 more (other country
   domains, a shop domain). Nothing else counts as owned.
2. **Brand name.** Taken from Organization JSON-LD `name`, else `og:site_name`, else the home page `<title>` up to the
   first separator; the visitor can correct it. The report shows the name used.
3. **Prompt panel.** A fixed, dated list in `rules/impostor-prompts.json` (data, not code, like `rules/agents.json`),
   weighted to the riskiest intents (IM-3): refund or cancel, login or account, customer support contact, official
   website, where to buy or pricing. Each prompt names the brand and nothing about the visitor. The panel size is a
   section 7 answer.
4. **Answer engines** sit behind an `AnswerEngine` interface, the same pattern as `FixListModel` (D-25): each returns the
   answer text and the cited URLs. Tests and e2e use committed recorded responses only. Live adapters run only when
   their key is set; cloud sessions never call them. Candidates, to be confirmed against each vendor's current docs at
   build time: Perplexity's Sonar API (returns citations), OpenAI's API with web search (returns URL citations), Gemini
   with Google Search grounding (returns grounding sources). Which ones go live is a section 7 answer.
5. **Classifier** (pure function, unit tested): each cited host is
   - **owned**: on the owned list or a subdomain of it;
   - **look-alike**: not owned, and any of: the brand token or an owned label inside the host (`brand-support.com`,
     `brandrefunds.net`); an owned label under another suffix (`brand.co` vs `brand.com`); edit distance 1–2 from an owned
     label; a hyphen inserted or removed; a free-hosting path that names the brand (`sites.google.com/view/brand-login`,
     the Netcraft example);
   - **other**: everything else (news, review sites, marketplaces). Not flagged.
   Registrable-domain parsing needs the public suffix list; adding a dependency for it is called out in the PR.
6. **Wording.** A flagged host is "a site not on your list of domains, cited as a source for {brand}". Never "impostor",
   "fake" or "scam" as a verdict about a named domain. The section says we did not visit the site or check who owns it.
   Wording is proposed and is Shane's to edit before deploy (as PRD-04).
7. **Evidence.** For each flagged host: the prompt, the assistant, the date and time, the cited URL, and a short clip of
   the answer around the citation (clipped at 2,000 characters, as other evidence, D-127 family).
8. **What to do.** Plain steps, no numbers: check each URL letter by letter; ask your registrar or the host's registrar
   for an abuse review; consider registering the obvious look-alikes; publish your official URLs for login, refunds and
   support on your own site (and in llms.txt and Organization JSON-LD `sameAs`, which Crawlspace already checks). No
   claim that this stops AI from citing them.
9. **Snapshot and re-scoring.** Raw answers and citations are stored with the scan. A rerun from the operator page
   re-classifies the stored answers and does not ask the assistants again, so a stored scan reads the same way (CS-01).
   Asking again is a new scan.
10. **Limits and cost.** Per-visitor and global caps for impostor checks, separate from scan caps; a same-brand cache
    window. Numbers are Shane's (section 7). No cost estimate goes in the docs until Shane reads the vendors' bills
    (D-85).
11. **Lead capture.** The report shows how many hosts were flagged and the first one. The full prompt-by-prompt log is in
    the PDF, behind the existing gate (HubSpot, D-36), so it adds nothing new to consent.
12. **Fixtures.** A recorded panel for a fixture brand (invented name, no real company, per the run policy) with one owned
    citation, two look-alikes and one "other"; an e2e test of the report section. No existing fixture's score changes.

## 6. Acceptance

- Classifier unit tests cover every rule in requirement 5, plus false-positive guards: an owned subdomain, a marketplace
  listing, a news article that names the brand.
- With no engine key set, the section says the check is not available and the scan otherwise runs exactly as today.
- With recorded responses, the fixture report shows the two look-alikes with full evidence and no verdict words.
- Rerunning a stored scan makes no engine call (asserted in a test).
- All existing fixtures equal their `expected.json`; CS-01..CS-05, unit, e2e and base-path suites green.

## 7. Questions for Shane: 1 (a), 2 (a), 3 (a), 4 (a) answered 2026-12-09 (D-174); 5 (a proposed start) answered 2026-12-11 (D-175)

1. **Live engines on Render.** Each needs a new key and is billed per call; today there is no Anthropic key there, by
   your choice. (a) Build with recorded responses, and run it live only on your Mac with your keys until you have read a
   real bill *(recommended: proves it and its cost before the public can spend your money)*; (b) one engine live
   (Perplexity, which returns citations natively); (c) all three live at launch.
2. **Score.** (a) A separate section; the /100 score is unchanged *(recommended: the score measures the site, and this
   measures third parties and varies run to run)*; (b) a new category G with a weight.
3. **When it runs.** (a) An opt-in box on the form ("Also check what AI assistants cite for my brand") *(recommended:
   controls cost and keeps today's scan as is)*; (b) every scan; (c) operator page only.
4. **No-key fallback.** A sweep for registered look-alike domains (DNS only, the dnstwist idea) that needs no AI key,
   labelled "registered look-alikes", not "cited by AI". (a) Later *(recommended: different claim, separate PRD)*;
   (b) in v1.
5. **Panel size and limits.** Prompts per engine, visitor and global caps, cache window. Recommended starting point:
   8 prompts, the same caps as the PDF gate (D-127), a 24-hour same-brand cache. Yours to change.

## 8. Risks

- **Naming a third party.** Calling a real site an impostor could be wrong or defamatory. Requirement 6 keeps the report
  to what we observed; a legal read of the wording before deploy is advised.
- **Visiting a phishing site.** Out of scope on purpose (no fetch of flagged hosts).
- **Noise.** Answers vary by run, model and region; one run is a sample, and the report says so.
- **API vs app gap.** API answers may not match the consumer apps. Stated in the section.
- **Vendor terms.** Each engine's terms on storing and showing its answers must be read before going live.
- **Copy.** Scrunch's figures may appear in LinkedIn or landing copy only with Scrunch named as the source.
