import { existsSync } from "node:fs";
import { join } from "node:path";
import { exampleFromDir, type ExampleReport } from "@/lib/example";
import { injectedDeps } from "./crawl-options";

/**
 * The example report (PRD-06 requirements 4 and 5; Shane, 2026-12-03: a static file in examples/, not a database row,
 * so retention (PRD-03) and database resets never remove it). The snapshot saved by
 * `npm run scan eventoolkit.labintelligence.co -- --save examples/eventoolkit-labintelligence-co` is scored on read by the same engine as every
 * scan (deterministic, CS-01) with the template fix list (no model call). Nothing is written anywhere.
 */
export const EXAMPLE_NAME = "eventoolkit-labintelligence-co";

export type { ExampleReport };

/** The example's folder; the e2e harness may point it at a fixture (in-process only, D-27). */
export function exampleDir(): string {
  return injectedDeps()?.exampleDir ?? join(process.cwd(), "examples", EXAMPLE_NAME);
}

let cache: { dir: string; value: Promise<ExampleReport | null> } | null = null;

async function build(dir: string): Promise<ExampleReport | null> {
  if (!existsSync(join(dir, "snapshot.json"))) return null;
  return exampleFromDir(dir);
}

/**
 * For the pages that only link to the example (home, sitemap, llms.txt): a broken example folder is logged and treated
 * as no example, so it can never take the landing page down (review D-165). /example itself uses loadExample and fails.
 */
export async function exampleOrNull(): Promise<ExampleReport | null> {
  try {
    return await loadExample();
  } catch (e) {
    console.error(`crawlspace: the example report in ${exampleDir()} could not be read: ${e instanceof Error ? e.message : String(e)}`);
    return null;
  }
}

/** The example report, or null when no example has been saved yet. A broken example is an error, not a silent null. */
export function loadExample(): Promise<ExampleReport | null> {
  const dir = exampleDir();
  if (!cache || cache.dir !== dir) cache = { dir, value: build(dir) };
  return cache.value;
}
