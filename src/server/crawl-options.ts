import type { CrawlOptions } from "@/lib/crawl";
import type { FixListModel } from "@/lib/fixlist";
import type { AnswerEngine } from "@/lib/impostor";
import type { ImpostorLimits, PdfLimits, ScanLimits } from "./limits";

/**
 * Test hook (D-27). Only scripts/e2e-server.ts sets this, in-process, before the app handles a request.
 * Nothing in env, config or HTTP input can set it, so production always uses the real SSRF guard (D-22/D-23).
 */
export const INJECT_KEY = Symbol.for("crawlspace.e2e.scanDeps");

export interface InjectedScanDeps {
  crawl?: Pick<CrawlOptions, "guard">;
  model?: FixListModel | null;
  /** The e2e harness runs many scans and PDF downloads from one address in a few minutes (PRD-03); production never sets these. */
  scanLimits?: ScanLimits;
  pdfLimits?: PdfLimits;
  /** Recorded answer engines for the impostor check (PRD-08); production reads keys from env instead. */
  impostorEngines?: AnswerEngine[];
  impostorLimits?: ImpostorLimits;
  /** Folder of the example report (PRD-06); the harness points it at a fixture when examples/ has none. */
  exampleDir?: string;
}

export function injectedDeps(): InjectedScanDeps | undefined {
  return (globalThis as { [INJECT_KEY]?: InjectedScanDeps })[INJECT_KEY];
}
