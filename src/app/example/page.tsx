import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BrandFooter, BrandHeader } from "@/app/components/BrandBar";
import { formatWhen } from "@/app/components/present";
import { Report } from "@/app/components/Report";
import { ScanForm } from "@/app/components/ScanForm";
import { EXAMPLE_TEXT } from "@/lib/report/words";
import { loadExample } from "@/server/example";
import { brandCheckAvailable } from "@/server/answer-engines";
import { ownershipEnabled } from "@/server/ownership";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const ex = await loadExample();
  return { title: ex ? `Example report: ${ex.host} · Crawlspace by Lab Intelligence` : "Example report · Crawlspace" };
}

/**
 * The example report (PRD-06 requirement 5): a saved scan read from examples/ (a static
 * file, never a database row). No email gate and no PDF panel (D-35: only the PDF is gated, and this is not a visitor's
 * scan). A banner says it is a saved example, so it is not mistaken for a live scan.
 */
export default async function ExamplePage() {
  const ex = await loadExample();
  if (!ex) notFound();
  return (
    <>
      <BrandHeader action={<a href="#scan-yours" className="btn btn-secondary">{EXAMPLE_TEXT.scanYours}</a>} />
      <main id="main" className="page" data-testid="example-report">
        <p className="callout note example-banner" data-testid="example-banner">
          <span className="callout-glyph" aria-hidden="true">
            i
          </span>
          <span>
            <strong>{EXAMPLE_TEXT.eyebrow}.</strong> {EXAMPLE_TEXT.banner(ex.host, formatWhen(ex.fetchedAt))}
          </span>
        </p>
        <Report
          report={ex.report}
          scannedAt={ex.fetchedAt}
          saved={{ label: EXAMPLE_TEXT.headingLabel, pagesText: EXAMPLE_TEXT.pagesSaved(ex.pageCount), crawlNote: EXAMPLE_TEXT.crawlNote(ex.pageCount) }}
        />
        <section className="stack" aria-labelledby="scan-yours">
          <h2 id="scan-yours" className="section-title" tabIndex={-1}>
            {EXAMPLE_TEXT.scanYours}
          </h2>
          <ScanForm brandCheck={brandCheckAvailable()} ownership={ownershipEnabled()} />
        </section>
      </main>
      <BrandFooter />
    </>
  );
}
