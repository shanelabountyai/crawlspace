import { formatScore } from "@/lib/report/grade";
import { OWNERSHIP_TEXT } from "@/lib/report/words";
import type { OwnershipSummary } from "@/lib/ownership";

const outOf = (n: number | null) => (n === null ? "n/a" : `${formatScore(n)} / 100`);

/**
 * The combined band (PRD-09 section 7), shown free on the report page only when the ownership questionnaire was
 * answered and CRAWLSPACE_OWNERSHIP_ENABLED=1. Bands and scores only; the per-question answers are in the PDF, behind
 * the existing email gate. The /100 score above it is unchanged. DRAFT wording (OWNERSHIP_TEXT), Shane edits.
 */
export function OwnershipSection({ summary: s }: { summary: OwnershipSummary }) {
  const T = OWNERSHIP_TEXT;
  return (
    <section aria-labelledby="ownership-h" className="stack ownership" data-testid="ownership" data-band={s.combined?.band ?? "none"}>
      <h2 id="ownership-h" className="section-title">
        {T.heading}
      </h2>
      {s.combined ? <p className="meta">{T.intro(s.weights.ownership, s.weights.technical)}</p> : null}
      <div className="card ownership-card">
        {s.combined ? (
          <p className="ownership-band" data-testid="ownership-band">
            <span className="ownership-band-label">{T.bandLabel}:</span> <strong>{T.band[s.combined.band] ?? s.combined.band}</strong>
            <span className="meta">, {T.combinedLine(formatScore(s.combined.score))}</span>
          </p>
        ) : (
          <p data-testid="ownership-no-technical">{T.noTechnical}</p>
        )}
        <dl>
          <dt>{T.ownershipLabel}</dt>
          <dd data-testid="ownership-score">
            {outOf(s.ownership.score)}, {T.band[s.ownership.band] ?? s.ownership.band}
            {s.combined ? <>, {T.weightOf(s.weights.ownership)}</> : null}
          </dd>
          <dt>{T.technicalLabel}</dt>
          <dd data-testid="ownership-technical">
            {outOf(s.technical.score)}
            {s.combined ? <>, {T.weightOf(s.weights.technical)}</> : null}
          </dd>
        </dl>
      </div>
      <p className="meta" data-testid="ownership-caveat">
        {T.caveat} {T.scoreUnchanged}
      </p>
      <p className="meta" data-testid="ownership-pdf-pointer">
        {T.pdfPointer}
      </p>
    </section>
  );
}
