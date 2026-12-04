# Live scan examples

Only domains Shane owns are committed here (D-06). The example report on the site (`/example`, PRD-06) is read from
`examples/labintelligence-co/` (Shane, 2026-12-03: labintelligence.co, kept as a static file and not a database row, so
retention and database resets never remove it; D-159). To save or refresh it:

```bash
npm run scan labintelligence.co -- --save examples/labintelligence-co
```

That writes the snapshot in the same on-disk format as `fixtures/sites/` (raw + rendered HTML, robots.txt, sitemap,
llms.txt, `snapshot.json`). The app scores it on read with the same checks as every scan and the standard fixes (no
model call), so the page changes only when the files or the checks change. Commit the folder and deploy; the home
page shows "See an example report" once `snapshot.json` is there.

**Status (2026-12-04): not saved yet.** The scheduled run could not reach labintelligence.co from its sandbox (DNS
lookup refused), so the example is your hand step. Until it is committed and deployed, the link stays hidden; the
e2e harness always uses a fixture shop in its place.
