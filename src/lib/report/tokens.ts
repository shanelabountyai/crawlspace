/**
 * The light colour tokens of docs/design/Tokens.dc.html, as `src/app/globals.css` defines them under `:root`, for the
 * PDF (PRD-05 requirement 6). Keys map to CSS names (`ink2` → `--ink-2`, `passFg` → `--pass-fg`);
 * tests/unit/report-pdf.test.ts fails if the two drift apart.
 */
export const LIGHT_TOKENS = {
  surface: "#ffffff",
  ink: "#16181d",
  ink2: "#3e434d",
  muted: "#565b66",
  line: "#d9d9d2",
  accent: "#0f5e63",
  passFg: "#1d4f91",
  partialFg: "#6b4100",
  failFg: "#9a2e0b",
  naFg: "#565b66",
  panel: "#16181d",
  panelMuted: "#c9cbd1",
  panelAction: "#7fd1cf",
} as const;
