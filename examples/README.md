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

**Status (2026-12-04): saved.** Scanned from Shane's machine on 2026-12-04 (snapshot time 2026-12-05 05:26 UTC):
https://www.labintelligence.co/ scored 100 / 100 (five categories at 100, Actionability not applicable, site type
`other`), so the example shows "Nothing to fix". It goes live with the next manual deploy.
