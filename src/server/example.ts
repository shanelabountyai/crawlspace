import { existsSync } from "node:fs";
import { join } from "node:path";
import { generateFixList } from "@/lib/fixlist";
import { scanSnapshot } from "@/lib/scan";
import { loadSnapshotFromDir } from "@/lib/snapshot";
import { injectedDeps } from "./crawl-options";
import type { ReportView } from "./store";

/**
 * The example report (PRD-06 requirements 4 and 5; Shane, 2026-12-03: a static file in examples/, not a database row,
 * so retention (PRD-03) and database resets never remove it). The snapshot saved by
 * `npm run scan labintelligence.co -- --save examples/labintelligence-co` is scored on read by the same engine as every
 * scan (deterministic, CS-01) with the template fix list (no model call). Nothing is written anywhere.
 */
export const EXAMPLE_NAME = "labintelligence-co";

export interface ExampleReport {
  host: string;
  /** When the saved scan was made (the snapshot's fetchedAt). */
  fetchedAt: string;
  pageCount: number;
  report: ReportView;
}

/** The example's folder; the e2e harness may point it at a fixture (in-process only, D-27). */
export function exampleDir(): string {
  return injectedDeps()?.exampleDir ?? join(process.cwd(), "examples", EXAMPLE_NAME);
}

let cache: { dir: string; value: Promise<ExampleReport | null> } | null = null;

async function build(dir: string): Promise<ExampleReport | null> {
  if (!existsSync(join(dir, "snapshot.json"))) return null;
  const snapshot = loadSnapshotFromDir(dir);
  const card = scanSnapshot(snapshot);
  const fixList = await generateFixList(card);
  const host = new URL(snapshot.url).host;
  return {
    host,
    fetchedAt: snapshot.fetchedAt,
    pageCount: snapshot.pages.length,
    report: {
      finalUrl: card.url,
      siteType: card.siteType,
      rubricVersion: 1,
      overall: card.overall,
      scorecard: card,
      fixList,
      // The saved snapshot keeps pages, not the request log: only the page count is known (the page says so).
      crawl: { pageRequests: snapshot.pages.length, assetRequests: 0, blockedBrowserRequests: 0, skipped: [], notes: [], rendered: snapshot.rendered !== false },
    },
  };
}

/** The example report, or null when no example has been saved yet. A broken example is an error, not a silent null. */
export function loadExample(): Promise<ExampleReport | null> {
  const dir = exampleDir();
  if (!cache || cache.dir !== dir) cache = { dir, value: build(dir) };
  return cache.value;
}
