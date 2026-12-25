import { generateFixList } from "./fixlist";
import { scanSnapshot } from "./scan";
import { loadSnapshotFromDir } from "./snapshot";
import type { ReportView } from "@/server/store";

/**
 * Score a saved snapshot folder for the example report (PRD-06, D-161). This reads files only: no crawl, no network,
 * no database. Live scans still go through scanUrl only (tests/unit/single-path.test.ts); this is the same offline
 * scoring as `npm run scan:fixture`, with the template fix list (no model call).
 */
export interface ExampleReport {
  host: string;
  /** When the saved scan was made (the snapshot's fetchedAt). */
  fetchedAt: string;
  pageCount: number;
  report: ReportView;
}

export async function exampleFromDir(dir: string): Promise<ExampleReport> {
  const snapshot = loadSnapshotFromDir(dir);
  const card = scanSnapshot(snapshot);
  const fixList = await generateFixList(card);
  return {
    host: new URL(snapshot.url).host,
    fetchedAt: snapshot.fetchedAt,
    pageCount: snapshot.pages.length,
    report: {
      finalUrl: card.url,
      siteType: card.siteType,
      rubricVersion: card.rubricVersion,
      overall: card.overall,
      scorecard: card,
      fixList,
      // The saved snapshot keeps pages, not the request log: only the page count is known (the page says so).
      crawl: { pageRequests: snapshot.pages.length, assetRequests: 0, blockedBrowserRequests: 0, skipped: [], notes: [], rendered: snapshot.rendered !== false },
    },
  };
}
