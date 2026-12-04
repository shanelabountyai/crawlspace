/**
 * Status glyphs as inline SVG (PRD-05 requirement 2; review 2026-11-20, DS-3). The text characters ✓ ◐ ✕ – depend on
 * the system font: "◐" drew as a 3-4 px sliver with the fallback fonts (D-48). The SVG is the same size everywhere,
 * takes the pill's colour and is hidden from assistive technology: the word next to it is the status (DR-2).
 */
export type GlyphTone = "pass" | "partial" | "fail" | "na";

export function StatusGlyph({ tone }: { tone: GlyphTone | string }) {
  const t = (["pass", "partial", "fail", "na"].includes(tone) ? tone : "na") as GlyphTone;
  return (
    <svg className="status-glyph" data-glyph={t} width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      {t === "pass" ? <path d="M3 8.5l3.2 3.2L13 4.8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /> : null}
      {t === "partial" ? (
        <>
          <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="1.8" />
          <path d="M8 2a6 6 0 0 0 0 12z" fill="currentColor" />
        </>
      ) : null}
      {t === "fail" ? <path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /> : null}
      {t === "na" ? <path d="M4 8h8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /> : null}
    </svg>
  );
}
