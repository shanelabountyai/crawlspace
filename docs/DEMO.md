# Crawlspace — demo walk-through

For a ten-minute demo to a hiring manager of the live product at https://assess.labintelligence.co/agent-readiness
(also served directly at https://crawlspace.onrender.com, D-147). One story in six stops: the problem, a scan, the
score, the fixes, the PDF, and how the work was governed. Restructured on 2026-12-04 (PRD-06 requirement 1, review
Decision 8a); the 15-stop version is in git history.

Each stop carries one of three marks (D-87):

- **verified live (GET)**: a run fetched the live page with a read-only GET and saw what is described.
- **verified locally**: seen on a local production build with the repo's e2e harness and synthetic fixture sites
  (`npm run demo`, port 7901). Not seen on the live site.
- **not yet clicked through by the owner**: only a person can do it on the live site (it submits a form, needs a
  phone, or needs an inbox). Nobody has done it in a recorded run.

Which commit Render serves is not recorded in the repo; Shane deploys by hand (auto-deploy is off, D-148).

## Before the demo (You: once, the day before)

1. **You:** open the live site and wait for the home page. Whether the service sleeps when idle depends on the Render
   plan, which no run has read.
2. **You:** run one scan of a site you own on the live site and keep the report link (D-06). Do not find out during
   the demo.
3. **You:** the example report. Once the saved scan of eventoolkit.labintelligence.co (D-166) is committed (`examples/README.md`) and
   deployed, the home page shows "See an example report" (`/example`): a fallback if the live scan is slow. Until
   then the link is not shown. **Committed in PR #25; live after the next deploy.**
4. **Crawlspace's own score: 100 / 100**, checked 2026-12-07 against the live site
   (`https://crawlspace.onrender.com/agent-readiness`, deployed at 046ff9c, scanned by the CLI on main). It was 75.6
   before the D-170 metadata and 95.1 before the D-172 host-root robots.txt redirect. The root
   `https://crawlspace.onrender.com/` answers 404, so the scan treats `/agent-readiness/` as the home page and says so
   in a note (D-167, D-169). Every category is 100 and every check passes or does not apply. What to concede before
   you're asked: the host root's `/robots.txt` is a 308 redirect to the base-path one, not a file of its own (D-172),
   and 100 is over the checks that apply. Six do not: A2 (Crawlspace has no verified AI-agent list yet) and, because
   the site type is the default `other`, C2, C3, E1, E3 and E4 (product, event, call to action, guest path, CAPTCHA).
   **You:** run the same
   scan in the live UI and confirm the score matches. Its robots.txt, sitemap.xml and llms.txt are served by the app
   since PRD-06 (text: `src/lib/dogfood.ts`, a proposal you edit; the sitemap needs `CRAWLSPACE_PUBLIC_ORIGIN`,
   `docs/DEPLOY.md`).

## The walk-through

| # | Stop | What to show | What to say | Mark |
|---|---|---|---|---|
| 1 | The problem | The home page: "Can AI agents shop, book or buy on your site?" and the two cards "What the scan does" / "What it never does". | If an AI agent tried to buy from this site today, where would it stop? Sites are built for a person with a browser: a price that appears only after scripts run, a cart that asks for a password first, nothing that tells a machine what the site offers. Crawlspace checks for those stops. | Home page: **verified live (GET)** 2026-11-20 (D-83); the deployed commit is not verified |
| 2 | Paste a URL | Type the address of a site you own and press **Scan my site**. The progress screen shows while it reads. | It reads up to 15 public pages, one a second, follows robots.txt, never submits a form or logs in. About a minute. | **verified locally** (fixture site, about 10 seconds). Live: the owner scanned labintelligence.co on crawlspace.onrender.com in the 2026-11-20 smoke test (`docs/RELEASE_NOTES.md`), before the `/agent-readiness` address (D-147); on the current address, **not yet clicked through by the owner** |
| 3 | Score and grades | The score out of 100 with "Ready", "Partly ready" or "Not ready", then six letter grades: Access, Readable without JS, Structured data, Machine guidance, Actionability, Speed. | A weighted share of the checks that apply; checks that do not apply are left out, not counted as passes. Letters: A 90+, B 80+, C 70+, D 60+, F below 60 (D-34). | **verified locally** (the walled fixture shop: 65.1 / 100, "Partly ready"). Live: the report was seen in the owner's 2026-11-20 smoke test on crawlspace.onrender.com (`docs/RELEASE_NOTES.md`); on the current address, **not yet clicked through by the owner** |
| 4 | The fix list | "Fix these first": each fix names the page it found the problem on and the check it comes from. | With an API key the list is written by AI, and a validator throws out any suggestion that cites a check or page the scan did not produce (D-28, CS-04). Without a key each failing check gets a standard fix. | **verified locally**, with templates and with a recorded model reply. Whether the live site has an API key: **not verified** |
| 5 | The PDF | "Take this report to your team", right after the fixes. Type `not-an-email` (refused: "Check the address."), then a real address and press **Download PDF**. | The report on screen is free; only the PDF asks for an email (D-35). The email is stored with the scan; HubSpot is off unless switched on (D-36). | **verified locally** (refusal shown, a PDF downloaded). Live: the owner downloaded a PDF in the 2026-11-20 smoke test on crawlspace.onrender.com (`docs/RELEASE_NOTES.md`), before the panel moved after the fixes (PR #15) and before the `/agent-readiness` address (D-147). On the current address, and the `not-an-email` refusal live: **not yet clicked through by the owner**; opening it from a real inbox or phone is an owner step |
| 6 | How it was governed | `docs/DECISIONS.md` and `tests/invariants/`. | Every judgment call is a numbered decision with the options and who can change it. Five rules are tests that cannot be skipped: same input, same score (CS-01); polite crawling (CS-02); no private addresses (CS-03); no invented fixes (CS-04); not-applicable is not a pass (CS-05). | Files, not a screen: both exist in the repo (`tests/unit/docs-links.test.ts` checks every path named here). Showing them in a demo: **not yet clicked through by the owner** |

## What to leave out

- The operator page and the health route: they are for running the service, not for the story.
- A2 ("AI user agents are allowed by robots.txt"): since 2026-12-30 the repo checks 17 agent names, each read on its
  operator's own documentation (D-230). The live site shows "Not applicable" until that is deployed. A detour either way.
- The "suggestions dropped" count: on the local demo it comes from a recorded model reply written to contain
  invented items (D-86). If you mention it, say "in my own demo, from a recorded reply". A live scan shows a count only
  when a real model reply had suggestions that failed validation.

## Offline fallback

If the live site is slow or down, the README "Demo script" runs the same product on a laptop with no internet after
`npm ci`: `npm run demo`, then http://127.0.0.1:7901 with the fixture sites `http://walledshop.test:7911/` and
`http://goodshop.test:7911/`. Every local mark above was produced on that harness. Until a real example is committed,
the harness's "See an example report" link opens a fixture shop, not the eventoolkit example (always, by design).

Read `docs/REVIEW-2026-11-20.md` before a demo for what is still open. Evidence for the live marks:
`docs/RELEASE_NOTES.md` "Live verification".
