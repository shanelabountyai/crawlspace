# Live scan examples

Only domains Shane owns are committed here (D-06). The example report on the site (`/example`, PRD-06) is read from
`examples/eventoolkit-labintelligence-co/` (Shane, 2026-12-03: kept as a static file and not a database row, so
retention and database resets never remove it; D-159). To save or refresh it:

```bash
npm run scan eventoolkit.labintelligence.co -- --save examples/eventoolkit-labintelligence-co
```

That writes the snapshot in the same on-disk format as `fixtures/sites/` (raw + rendered HTML, robots.txt, sitemap,
llms.txt, `snapshot.json`). The app scores it on read with the same checks as every scan and the standard fixes (no
model call), so the page changes only when the files or the checks change. Commit the folder and deploy; the home
page shows "See an example report" once `snapshot.json` is there.

**Status (2026-12-05): saved, eventoolkit.labintelligence.co (D-166).** labintelligence.co was scanned first and
scored 100 / 100, so its example showed "Nothing to fix" and no fix list; Shane picked eventoolkit instead. Its
saved scan scores 34.1 / 100 (A 83.3, B 0, C 0, D 0, E 0, F 100): the main heading and 57% of the visible text need
JavaScript, no sitemap, no JSON-LD, no llms.txt, no OpenGraph, one unlabelled field. It goes live with the next manual
deploy.
