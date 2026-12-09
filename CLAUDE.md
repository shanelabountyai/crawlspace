# CLAUDE.md — Crawlspace

Build-log #25: agent-readiness scanner. Point it at a site, get a scorecard (/100 overall, A–F per category) of how well AI agents can read and act on it, plus a ranked fix list. Lab Intelligence lead magnet. Standalone Next.js + Playwright + Prisma; no accounts or orgs (D-01).

**Live:** https://assess.labintelligence.co/agent-readiness, through the Cloudflare Worker `crawlspace-proxy` (D-147); the app runs on Render (https://crawlspace.onrender.com). Render auto-deploy is off; Shane deploys by hand.

## Read first
1. `NEXT.md` — session state; the top section is the latest run.
2. `docs/DECISIONS.md` — **authoritative decision log (D-01 onward)**. A decision there outranks the PRD.
3. `docs/PRD.md` and `docs/prds/` (PRD-01 to PRD-08). `docs/DEPLOY.md` for Render, base path and operator page.
4. `docs/design/HANDOFF.md` for design calls.

## Decisions: where they live and how to add one
- Every product or run decision gets the next `D-` row in `docs/DECISIONS.md`: problem, options, decision, who can change it.
- If a question is already answered there, follow it. Do not ask Shane again.
- When Shane decides something in chat, the next session in this repo records it there before building on it.

- Chat decisions imported on 2026-12-02 are at the bottom of `docs/DECISIONS.md` under "Imported from chat (Dec 2 2026)". They have no D-numbers, and that section also lists what is still Unverified.

## Stack
Next.js on port **7900** (`npm run dev`), Playwright Chromium for rendering (D-02), Prisma on SQLite (D-03), and Vitest plus Playwright for tests. In production it is a Docker image (`node:22-bookworm`) on Render with a 1 GB disk (`render.yaml`). The live operator page is off, with `CRAWLSPACE_OPERATOR_PASSWORD` unset. The live fix list comes from templates, because there is no Anthropic key on Render (by Shane's choice).

## Production repo
This repo serves the public tool. Merging to `main` does not deploy, because `render.yaml` has `autoDeployTrigger: "off"`. Shane deploys by hand.

## Run policy
- Always branch and open a PR.
- **Scheduled or unattended runs merge their PR when CI is green** (D-148). That holds only while Render auto-deploy is off. If it is ever turned on, they stop at the PR again.
- **Any other PR waits for Shane.** That includes local or chat-started ones, such as the docs PR that imported these decisions. This follows the cross-repo rule that production repos wait for Shane.
- Never push straight to `main` and never force-push. Never change Render or Cloudflare settings, env vars or secrets, and never deploy. Do not edit `render.yaml` or the `Dockerfile` without Shane.
- Cloud sessions make no live model calls, since they have no Anthropic key. Use the fake model and the template fallback (D-25).
- Never call Notion, Stripe or Postman from an unattended run.
- No real company names in fixtures, and never print a secret.
- No invented numbers, metrics or testimonials in the product, the docs or the briefs (D-33, D-85).
- LinkedIn copy (`docs/LINKEDIN_DRAFTS.md`): never use the "26 to 3" figure, and never name PMI.
- End every session by updating `NEXT.md`: what was built, decided and left open, plus the gate output.

## Commands
`npm test` · `npm run lint` · `npm run typecheck` · `npm run build` · `npm run e2e` · `npm run e2e:base-path` · `npm run scan:fixture` · `npm run demo`

## Morning pickup (after an overnight cloud run)
1. Read the run's PR and the top section of `NEXT.md`: what was built, decided and left open, and the gate output.
2. **Clean, green, no open questions:** nothing to do; merge-when-green handles it (D-148). No need to pull it down.
3. **Needs judgment, checks failed, or it touches deploy or secrets:** pick it up locally. `git fetch`, check out the PR branch in VS Code, start Claude Code. It reads this file and `NEXT.md`, so it continues on the same branch and PR.
4. Make the decisions in that local session, not in chat, and record each one in the decision log (`docs/DECISIONS.md`) so tonight's run builds on it.
