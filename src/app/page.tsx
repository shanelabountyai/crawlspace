import type { Metadata } from "next";
import Link from "next/link";
import { BASE_PATH } from "@/lib/base-path";
import { homeOpenGraph } from "@/lib/dogfood";
import { EXAMPLE_TEXT, urlErrorText } from "@/lib/report/words";
import { exampleOrNull } from "@/server/example";
import { BrandHeader } from "./components/BrandBar";
import { ScanForm } from "./components/ScanForm";
import { publicOrigin } from "@/server/public-origin";
import { brandCheckAvailable } from "@/server/answer-engines";
import { ownershipEnabled } from "@/server/ownership";

export function generateMetadata(): Metadata {
  return { openGraph: homeOpenGraph(publicOrigin(), BASE_PATH) };
}

/** Scan form (Form.dc.html desktop, PhoneForm.dc.html at 390 px). */
export default async function Home({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const error = urlErrorText(typeof sp.error === "string" ? sp.error : null); // no-JS form post refused (D-61)
  // Only when a saved example exists (PRD-06 requirement 5): the link never promises a report that is not there
  const example = await exampleOrNull();
  return (
    <>
      <BrandHeader />
      <main id="main" className="page narrow">
        <div className="stack">
          <h1 className="display">Can AI agents shop, book or buy on your site?</h1>
          <p className="lede">Paste your website. Usually in under a minute you&apos;ll get a score out of 100, a grade for each of six areas and a ranked list of fixes. Free, no account.</p>
        </div>
        <ScanForm initialError={error} brandCheck={brandCheckAvailable()} ownership={ownershipEnabled()} />
        {example ? (
          <p className="meta example-link">
            <Link href="/example" data-testid="example-link">
              {EXAMPLE_TEXT.homeLink}
            </Link>{" "}
            {EXAMPLE_TEXT.homeHint(example.host)}
          </p>
        ) : null}
        <div className="info-grid">
          <section className="card info-card" aria-labelledby="does-h">
            <h2 id="does-h">What the scan does</h2>
            <ul>
              <li>Reads up to 15 public pages, one per second</li>
              <li>Reads each page the way an agent does, with and without JavaScript</li>
              <li>Follows your robots.txt, as CrawlspaceBot/0.1</li>
            </ul>
          </section>
          <section className="card info-card" aria-labelledby="never-h">
            <h2 id="never-h">What it never does</h2>
            <ul>
              <li>Submit forms, add to cart or check out</li>
              <li>Log in or read pages behind an account</li>
              <li>Scan private or internal addresses</li>
            </ul>
          </section>
        </div>
      </main>
    </>
  );
}
