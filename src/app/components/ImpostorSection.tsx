import { formatWhen, IMPOSTOR_TEXT } from "@/lib/report/words";
import type { ImpostorSummary } from "@/server/store";

/**
 * The impostor check on the report page (PRD-08 requirements 6 to 8 and 11): the brand and domains used, what was
 * asked, how many cited hosts are not on the visitor's list and resemble their brand, the first one with its evidence,
 * and what to do. Every listed host and the full log are in the PDF. No verdict words about a named domain.
 */
export function ImpostorSection({ summary: s }: { summary: ImpostorSummary }) {
  const perEngine = s.engines.length ? Math.round(s.questions / s.engines.length) : 0;
  const first = s.first;
  const ev = first?.evidence[0];
  return (
    <section aria-labelledby="impostor-h" className="stack impostor" data-testid="impostor" data-status={s.status}>
      <h2 id="impostor-h" className="section-title">
        {IMPOSTOR_TEXT.heading(s.brand)}
      </h2>
      <p className="meta" data-testid="impostor-brand">
        {IMPOSTOR_TEXT.brandUsed(s.brand, s.brandSource)} {IMPOSTOR_TEXT.ownedList(s.ownedDomains)}
      </p>
      {s.status === "unavailable" ? (
        <p className="callout note" data-testid="impostor-unavailable">
          <span className="callout-glyph" aria-hidden="true">
            i
          </span>
          <span>{IMPOSTOR_TEXT.notAvailable}</span>
        </p>
      ) : s.status === "limited" ? (
        <p className="callout note" data-testid="impostor-limited">
          <span className="callout-glyph" aria-hidden="true">
            i
          </span>
          <span>{IMPOSTOR_TEXT.limited}</span>
        </p>
      ) : (
        <>
          <p data-testid="impostor-asked">
            {IMPOSTOR_TEXT.asked(s.engines, perEngine, formatWhen(s.ranAt))}
            {s.failed > 0 ? <> {IMPOSTOR_TEXT.failed(s.failed)}</> : null}
            {s.reusedFrom ? <> {IMPOSTOR_TEXT.reused[s.reusedFrom]}</> : null}
          </p>
          <p data-testid="impostor-count" data-count={s.flaggedCount}>
            <strong>{s.flaggedCount === 0 ? IMPOSTOR_TEXT.noneFlagged : IMPOSTOR_TEXT.flaggedCount(s.flaggedCount)}</strong>
          </p>
          {first && ev ? (
            <div className="card" data-testid="impostor-first" data-host={first.host}>
              <h3 className="fix-title">{IMPOSTOR_TEXT.firstHeading}</h3>
              <p>
                <code>{first.host}</code>: {IMPOSTOR_TEXT.flaggedLabel(s.brand)}.
              </p>
              <dl>
                <dt>{IMPOSTOR_TEXT.assistant}</dt>
                <dd>{ev.engine}</dd>
                <dt>{IMPOSTOR_TEXT.askedAt}</dt>
                <dd>{formatWhen(ev.askedAt)}</dd>
                <dt>{IMPOSTOR_TEXT.question}</dt>
                <dd>{ev.question}</dd>
                <dt>{IMPOSTOR_TEXT.cited}</dt>
                <dd>
                  <code>{ev.url}</code>
                </dd>
                <dt>{IMPOSTOR_TEXT.clip}</dt>
                <dd>
                  <blockquote>{ev.clip}</blockquote>
                </dd>
                <dt>{IMPOSTOR_TEXT.whyFlagged}</dt>
                <dd>{IMPOSTOR_TEXT.rule[first.rule] ?? first.rule}</dd>
              </dl>
            </div>
          ) : null}
          <p className="meta" data-testid="impostor-caveat">
            {IMPOSTOR_TEXT.caveat}
          </p>
          {s.flaggedCount > 0 ? (
            <>
              <h3 className="fix-title">{IMPOSTOR_TEXT.todoHeading}</h3>
              <ol data-testid="impostor-todo">
                {IMPOSTOR_TEXT.todo.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ol>
              <p className="meta">{IMPOSTOR_TEXT.todoLimit}</p>
            </>
          ) : null}
          <p className="meta" data-testid="impostor-pdf-pointer">
            {IMPOSTOR_TEXT.pdfPointer}
          </p>
        </>
      )}
    </section>
  );
}
