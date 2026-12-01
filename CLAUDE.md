# CLAUDE.md — Crawlspace

Build-log #25: agent-readiness scanner. Point it at a site, get a scorecard (/100 overall, A–F per category) of how well AI agents can read and act on it, plus a ranked fix list. Lab Intelligence lead magnet. Standalone Next.js + Playwright + Prisma; no accounts or orgs (D-01).

**Live:** https://assess.labintelligence.co/agent-readiness, through the Cloudflare Worker `crawlspace-proxy` (D-147); the app runs on Render (https://crawlspace.onrender.com). Render auto-deploy is off; Shane deploys by hand.

## Read first
1. `NEXT.md` — session state; the top section is the latest run.
2. `docs/DECISIONS.md` — **authoritative decision log (D-01 onward)**. A decision there outranks the PRD.
3. `docs/PRD.md` and `docs/prds/` (PRD-01 to PRD-06). `docs/DEPLOY.md` for Render, base path and operator page.
4. `docs/design/HANDOFF.md` for design calls.

## Decisions: where they live and how to add one
- Every product or run decision gets the next `D-` row in `docs/DECISIONS.md`: problem, options, decision, who can change it.
- If a question is already answered there, follow it. Do not ask Shane again.
- When Shane decides something in chat, the next session in this repo records it there before building on it.

## Run policy
- Branch + PR. **Merge when CI is green** (D-148). Merging does not deploy.
- Never push straight to `main`, never force-push, never change Render or Cloudflare settings, env vars or secrets, never deploy.
- No live model calls in cloud sessions (no Anthropic key there); use the fake model and template fallback.
- No real company names in fixtures; never print a secret.
- End every session by updating `NEXT.md`: built, decided, left open, gate output.

## Commands
`npm test` · `npm run lint` · `npm run typecheck` · `npm run build` · `npm run e2e` · `npm run e2e:base-path` · `npm run scan:fixture` · `npm run demo`

## Morning pickup (after an overnight cloud run)
1. Read the run's PR and the top section of `NEXT.md`: what was built, decided and left open, and the gate output.
2. **Clean, green, no open questions:** nothing to do; merge-when-green handles it (D-148). No need to pull it down.
3. **Needs judgment, checks failed, or it touches deploy or secrets:** pick it up locally. `git fetch`, check out the PR branch in VS Code, start Claude Code. It reads this file and `NEXT.md`, so it continues on the same branch and PR.
4. Make the decisions in that local session, not in chat, and record each one in the decision log (`docs/DECISIONS.md`) so tonight's run builds on it.
