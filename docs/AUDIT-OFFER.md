# Agent-readiness audits: the offer (draft)

**Draft for Shane to edit. Not sent to anyone.** This repo is public, so anyone can read this page once it is pushed; keep
prices, names and target lists out of it. Lab Intelligence sells three things in order: a
fixed-price audit, a fix sprint, and a monthly re-scan. This page says what each one includes, how a batch of scans is
run, and what Shane still has to decide. Prices are open. There are no client names, results or benchmarks here
because the repo has none.

## 1. Settle before selling the first audit

1. **The audit tests whether robots.txt blocks AI agents by name, against a dated list.** Check A2 uses the 17 agents in
   `rules/agents.json`, each read on its operator's own documentation on 2026-12-30 (D-230). Three things to know:
   - The list ages. Re-check it before a batch if the last review is more than about three months old (a suggestion, not
     a measured interval): `docs/DEPLOY.md`, "How to re-verify the agent list".
   - A2 reads what robots.txt says, not what an agent does. The operators of `ChatGPT-User`, `Perplexity-User`,
     `Amzn-User` and `meta-externalfetcher` say those fetches may not follow it.
   - A2 scores the 10 search and user-triggered agents. The other 7 (AI training, or an operator's wider use of content)
     are named when blocked but cost no points, because blocking them is often a choice (D-235).
2. **Every sentence in the PDF is proposed wording.** Read one sample report from start to end first. The new wording is in
   `src/lib/audit/words.ts`; the fix wording is in `src/lib/fixlist/templates.ts`.
3. **The quick-win and larger-work groups are a judgement** (`src/lib/audit/effort.ts`, D-214). Check that you agree with
   each of the 22 rows.

## 2. The audit (fixed price)

**What the client gets:** one PDF about one site, with these sections in this order.

| Section | What is in it |
|---|---|
| Summary | Score out of 100, a letter for each of six categories, how many checks passed, the first three things to fix |
| Findings, ranked by impact | Each failed or partial check, why it matters, and what the scan found, with the page address |
| Fix plan | Quick wins, then larger work, each with what to change |
| Every check | All 22 checks and their result, including those that did not apply |
| Method and limits | How the site was read, which pages, how the score works, and what the audit does not tell you |

**What the scan covers:** the home page, product or event pages, and the cart or registration page, up to 15 page
requests in all. It fits online shops and event sites best. For any other type of site, several checks do not apply.

**What Shane adds by hand** (proposed, not built): read the evidence and check each finding on the live site, correct the
quick or larger grouping for that client, and go through the report on a call.

**What it does not include:** traffic, ranking or sales promises; a comparison with competitors; a security, legal,
privacy or accessibility audit; anything behind a login; any submitted form or purchase.

## 3. The fix sprint

**Proposed scope:** the client picks findings from the audit's fix plan, and Lab Intelligence gets them fixed or works
with the client's developer to fix them. At the end the site is scanned again, and the report's "What changed" section
shows which findings are now fixed.

**Agree in writing before starting:**

- Which findings, by number from the audit, are in the sprint.
- Who changes the site, and what access they need.
- Who approves changes to the firewall, the cart or the registration flow.
- What "done" means. Suggested: the check passes on the re-scan. Do not promise a score, because the score also depends
  on findings outside the sprint and on how fast the site answers that day.

## 4. The monthly re-scan

**What the client gets:** the full audit PDF again, with a "What changed since" section after the summary: the score
before and now, categories that moved, findings fixed, new findings, and those still open.

**How it reads the change:** check by check, not page by page. If a check applied in only one of the two scans, the
report says "not comparable" instead of calling it fixed. It also says so when the scoring rules, the site type or the
address changed between scans.

**It is run by hand.** Nothing is scheduled and nothing emails the client. Keep each month's folder, because the next
comparison needs it. The hosted app empties its reports after 90 days, and these files are separate from it.

## 5. How to run a batch

Run it on your own computer, from the repo folder. It calls no AI and costs nothing per scan.

1. Put the list in `audits/sites.txt`, one address per line. Lines that start with `#` are ignored. The repo is public, and git
   ignores `audits/`, so the command refuses a list or an output folder anywhere else in the repo.
2. Run it:

   ```bash
   npm run audit:batch -- audits/sites.txt
   ```

3. Open the new folder under `audits/`, named after the date and time. It has `summary.csv`, one row per site, and a folder
   per site with the PDF and `scan.json`.
4. Next month, name last month's folder:

   ```bash
   npm run audit:batch -- audits/sites.txt --previous audits/<last month's folder>
   ```

To draw a PDF again without scanning, for example after a wording change, or to compare two scans you already have:

```bash
npm run audit:report -- audits/<folder>/<site>/scan.json
npm run audit:report -- <new scan.json> --previous <old scan.json> --out audits/compare.pdf
```

**What it will and will not do:**

- It scans one site at a time, at most one request a second to each host, and gives up on a site after 10 minutes. One run
  takes up to 60 addresses.
- A site whose robots.txt turns the scanner away is not scanned. Its row says why, and there is no PDF. There is no way to
  override this.
- Each scan shows up in the site's logs as CrawlspaceBot, with a link to the public GitHub repo.

## 6. Decisions for Shane

| # | Decision | Options | Suggestion |
|---|---|---|---|
| 1 | Audit price | one fixed price; or by size or type of site | One fixed price, because every audit has the same page limit. **Amount: open** |
| 2 | Fix sprint price | fixed for an agreed list of findings; or by the day | Fixed for the agreed list. **Amount: open** |
| 3 | Monthly re-scan price and minimum term | month to month; or a minimum term | Month to month for the first clients. **Amount: open** |
| 4 | Does the audit price count toward the sprint? | yes; no | Open |
| 5 | Target vertical | online shops; event and registration sites; both | Pick one. The checks cover both |
| 6 | Target list | who is on it, where it comes from, how many | Open. Start with a few sites and read every report by hand before a larger batch |
| 7 | Does outreach use a scan of the prospect's own site? | (a) attach the full audit; (b) mention one finding and link to the free scan; (c) no scan until they reply | (b). It shows something real, keeps the paid report paid, and lets them check it themselves |
| 8 | Tell a site before scanning it for outreach? | no, it is a public read that obeys robots.txt; yes, ask first | Open. Decide before the first batch, because the scan is visible in their logs |
| 9 | Check AI agent names (section 1, item 1) before selling? | yes; sell now and say it is not covered | **Done 2026-12-30** (D-230). Run audits from a copy of the repo that has the list |
| 10 | AI-written fixes in client reports? | standard fixes only; AI-written and validated | Standard only for now (D-217). They read the same in every report and cost nothing |
| 11 | Terms | who writes the agreement, what it says about liability and about changes to a client's site | Have it reviewed before the first sprint |

Publishing any other company's score stays your call each time (D-06). Outreach email has its own legal rules; this draft
does not cover them.
