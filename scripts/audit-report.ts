/**
 * npm run audit:report -- <scan.json> [--previous <scan.json>] [--out <file.pdf>]
 * Draws the client audit PDF again from a saved scan, without scanning: after a wording change, or to compare two
 * scans you already have. Nothing is fetched and no AI is called.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { auditFileName, buildAudit, parseAuditRecord, renderAuditPdf } from "../src/lib/audit";
import { assertNotCommittable } from "../src/server/audit-batch";

const USAGE = "usage: npm run audit:report -- <scan.json> [--previous <scan.json>] [--out <file.pdf>]";
const read = (file: string) => parseAuditRecord(readFileSync(file, "utf8"));

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { out: { type: "string" }, previous: { type: "string" } } });
  const file = positionals[0];
  if (!file || positionals.length > 1) throw new Error(USAGE);
  const record = read(file);
  const audit = buildAudit(record, values.previous ? read(values.previous) : null);
  const out = values.out ?? join(dirname(file), auditFileName(record.scorecard.url, record.scorecard.fetchedAt));
  assertNotCommittable(dirname(out), process.cwd());
  if (values.out && existsSync(out)) throw new Error(`${out} exists; choose another name`);
  writeFileSync(out, await renderAuditPdf(audit));
  console.log(out);
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(2);
});
