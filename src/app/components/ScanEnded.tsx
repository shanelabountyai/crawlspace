import { SCAN_SCREEN_TEXT } from "@/lib/report/words";

/**
 * Two plain end states that are not errors (PRD-03): a report emptied by retention ("expired", requirement 7) and
 * a scan the page stopped waiting for ("stale", requirement 9). The page puts the prefilled scan form under it.
 */
export function ScanEnded({ kind, url }: { kind: "expired" | "stale"; url: string }) {
  const text = SCAN_SCREEN_TEXT[kind];
  return (
    <section className="stack" aria-labelledby="ended-h" data-testid={`scan-${kind}`}>
      <p className="eyebrow">{url}</p>
      <h1 id="ended-h" className="title">
        {text.title}
      </h1>
      <p className="body-2">{text.body}</p>
    </section>
  );
}
