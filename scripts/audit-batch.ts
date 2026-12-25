/**
 * npm run audit:batch -- <file> [--previous <run folder>] [--out <folder>]
 * Scans every site in a text file (one address per line, # for comments) one after another and writes a client audit
 * PDF, the saved scan and one summary.csv row per site to audits/<date-time>/ (gitignored). --previous adds a "What
 * changed" section for sites that are in an earlier run's folder. No AI is called.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { assertNotCommittable, AUDITS_DIR, parseUrlList, runBatch } from "../src/server/audit-batch";

const USAGE = "usage: npm run audit:batch -- <file with one address per line> [--previous <run folder>] [--out <folder>]";

async function main(): Promise<number> {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { out: { type: "string" }, previous: { type: "string" } } });
  const file = positionals[0];
  if (!file || positionals.length > 1) throw new Error(USAGE);
  const outDir = values.out ?? join(AUDITS_DIR, new Date().toISOString().slice(0, 19).replace(/:/g, "") + "Z");
  assertNotCommittable(file, process.cwd());
  assertNotCommittable(outDir, process.cwd());
  const urls = parseUrlList(readFileSync(file, "utf8"));
  const rows = await runBatch(urls, { outDir, previousDir: values.previous, log: console.log });
  const done = rows.filter((r) => r.status === "done").length;
  console.log(`\n${done} of ${rows.length} sites have a report. Summary: ${join(outDir, "summary.csv")}`);
  return done > 0 ? 0 : 1;
}

// exit() because a scan stopped at its deadline may still be winding down
main().then((code) => process.exit(code), (e: unknown) => {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(2);
});
