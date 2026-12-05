// PRD-07 requirement 6: a path-scoped report says what was scored, on the page and in the PDF, in place of the deep-link note.
import { describe, expect, it } from "vitest";
import { fixtureAgents, fixtureSnapshot } from "@/lib/fixtures";
import { generateFixList } from "@/lib/fixlist";
import { renderReportPdf } from "@/lib/report/pdf";
import { REPORT_TEXT } from "@/lib/report/words";
import { scanSnapshot } from "@/lib/scan";
import { clipCrawl, summariseCrawl } from "@/server/store";
import { pdfText } from "../helpers/pdf-text";

describe("path-scope note", () => {
  it("wording", () => {
    expect(REPORT_TEXT.pathScope("crawlspace.onrender.com", 404, "/agent-readiness/")).toBe(
      "The root of crawlspace.onrender.com answered 404, so this report treats /agent-readiness/ as the site's home page.",
    );
  });

  it("the stored crawl summary keeps the scope; a root scan stores none", () => {
    const base = { requests: [], renderEvents: [], skipped: [], notes: [], rendered: true };
    expect(clipCrawl(summariseCrawl({ ...base, scope: { path: "/app/", rootStatus: 410 } })).scope).toEqual({ path: "/app/", rootStatus: 410 });
    expect("scope" in summariseCrawl(base)).toBe(false);
  });

  it("the PDF carries the note and not the deep-link note", async () => {
    const card = scanSnapshot(fixtureSnapshot("subpath-app"), { agents: fixtureAgents() });
    const crawl = { pageRequests: 4, assetRequests: 0, blockedBrowserRequests: 0, skipped: [], notes: [], scope: { path: "/app/", rootStatus: 404 } };
    const flat = pdfText(await renderReportPdf({ finalUrl: card.url, enteredUrl: "https://subpath-app.example/app", scorecard: card, fixList: await generateFixList(card), crawl })).replace(/\s+/g, " ");
    expect(flat).toContain("The root of subpath-app.example answered 404, so this report treats /app/ as the site's home page.");
    expect(flat).not.toContain("You entered");
  });
});
