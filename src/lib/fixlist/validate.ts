import { z } from "zod";
import { inputUrls, normaliseUrl } from "./input";
import { DROP_REASONS, ModelFixSchema, type DroppedItem, type DropReason, type FixInput, type FixItem } from "./types";

/**
 * Anything shaped like a rubric check ID (rules/weights.json uses A1..F2; [A-F] + 1–2 digits), in either case. What is
 * found is then compared exactly as written, so "e1" is not accepted for E1 (PRD-04 requirement 9; review, CQ-10).
 */
const CHECK_ID_IN_TEXT = /\b[A-Fa-f][0-9]{1,2}\b/g;
/** Absolute URLs in prose. Trailing punctuation is trimmed before comparing. */
const URL_IN_TEXT = /https?:\/\/[^\s"'<>`]+/gi;
/**
 * URLs written without a scheme (PRD-04 requirement 9): "//host.tld…" and "host.tld/path". A cited URL must be an
 * absolute http(s) URL, so these are never acceptable, whatever they point at. A bare file name ("robots.txt"), a
 * path ("/sitemap.xml"), a host with no path ("schema.org") and an email address are not matched.
 */
const PROTOCOL_RELATIVE_IN_TEXT = /(?<![:\w/])\/\/[\w[][^\s"'<>`]*/gi;
const SCHEMELESS_IN_TEXT = /(?<![\w@.:/-])(?:(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}|\d{1,3}(?:\.\d{1,3}){3})(?::\d{1,5})?\/[^\s"'<>`]*/gi;
/** Any other scheme followed by "//" (ftp://, hxxp://): never an http(s) URL from the evidence. */
const OTHER_SCHEME_IN_TEXT = /\b(?!https?:)[a-z][a-z0-9+.-]{1,15}:\/\/[^\s"'<>`]+/gi;
/** Zero-width and joining characters that can hide inside a host name. */
const INVISIBLE = /[\u200b-\u200d\u2060\ufeff\u00ad]/g;

export class UnparseableOutput extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnparseableOutput";
  }
}

export interface ValidationResult {
  kept: FixItem[];
  dropped: DroppedItem[];
  byReason: Record<DropReason, number>;
}

/** Pull the JSON object out of a model reply (allows a ```json fence around it). Throws UnparseableOutput. */
export function parseModelOutput(text: string): unknown[] {
  let body = text.trim();
  const fence = body.match(/^```(?:json)?\s*\n([\s\S]*?)\n```$/i);
  if (fence) body = fence[1]!.trim();
  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch {
    throw new UnparseableOutput("model output is not JSON");
  }
  const top = z.object({ fixes: z.array(z.unknown()) }).safeParse(data);
  if (!top.success) throw new UnparseableOutput('model output has no "fixes" array');
  return top.data.fixes;
}

function urlsInText(text: string): string[] {
  return (text.match(URL_IN_TEXT) ?? []).map((u) => u.replace(/[.,;:!?)\]}]+$/, ""));
}

/**
 * The text every pattern below is run on: compatibility form (NFKC: fullwidth letters and stops become plain ones),
 * invisible characters removed, and the other dots a browser reads as "." made plain, so neither a host nor a scheme
 * can be disguised ("https:<zero-width space>//…" is read as the https URL it is, and checked against the evidence).
 */
function plainText(text: string): string {
  return text.normalize("NFKC").replace(INVISIBLE, "").replace(/[\u3002\uff0e\uff61]/g, ".");
}

/** URLs in (already plain) prose that are not absolute http(s) URLs, looked for after the absolute ones have been taken out. */
function schemelessUrlsInText(plain: string): string[] {
  const other = plain.match(OTHER_SCHEME_IN_TEXT) ?? [];
  const rest = plain.replace(OTHER_SCHEME_IN_TEXT, " ").replace(URL_IN_TEXT, " ");
  return [...other, ...(rest.match(PROTOCOL_RELATIVE_IN_TEXT) ?? []), ...(rest.replace(PROTOCOL_RELATIVE_IN_TEXT, " ").match(SCHEMELESS_IN_TEXT) ?? [])];
}

/**
 * CS-04: keep only fixes that stay inside the input. An item is dropped (and counted) when
 * - it does not match the schema (malformed),
 * - its checkId is not one of the input's failed/partial checks (unknown-check),
 * - it cites a URL, in evidenceUrls or anywhere in its text, that is not an input evidence URL, or that is written
 *   without http:// or https:// ("//host/x", "host.tld/x") (unknown-url),
 * - its text names a check ID that is not in the input, compared exactly as written (unknown-check-in-text),
 * - an earlier kept item already covers the same check (duplicate).
 */
export function validateFixes(raw: readonly unknown[], inputs: readonly FixInput[]): ValidationResult {
  const ids = new Set(inputs.map((i) => i.checkId));
  const urls = inputUrls(inputs);
  const kept: FixItem[] = [];
  const dropped: DroppedItem[] = [];
  const byReason = Object.fromEntries(DROP_REASONS.map((r) => [r, 0])) as Record<DropReason, number>;
  const drop = (reason: DropReason, detail: string) => {
    dropped.push({ reason, detail });
    byReason[reason]++;
  };

  raw.forEach((entry, idx) => {
    const parsed = ModelFixSchema.safeParse(entry);
    if (!parsed.success) return drop("malformed", `fix #${idx + 1} does not match the expected shape`);
    const fix = parsed.data;
    const checkId = fix.checkId.trim();
    if (!ids.has(checkId)) return drop("unknown-check", `fix #${idx + 1} cites check "${checkId}", which is not a failed or partial check in this scan`);

    const text = plainText([fix.title, fix.why, fix.how].join("\n"));
    const cited = [...fix.evidenceUrls, ...urlsInText(text)];
    for (const u of cited) {
      const n = normaliseUrl(u);
      if (!n || !urls.has(n)) return drop("unknown-url", `fix #${idx + 1} (${checkId}) cites ${u}, which is not in the scan evidence`);
    }
    const bare = schemelessUrlsInText(text)[0];
    if (bare) return drop("unknown-url", `fix #${idx + 1} (${checkId}) cites ${bare.slice(0, 200)}, which is not an absolute http(s) URL from the scan evidence`);
    const strayId = (text.match(CHECK_ID_IN_TEXT) ?? []).find((id) => !ids.has(id));
    if (strayId) return drop("unknown-check-in-text", `fix #${idx + 1} (${checkId}) mentions check ${strayId}, which is not a failed or partial check in this scan`);
    if (kept.some((k) => k.checkId === checkId)) return drop("duplicate", `fix #${idx + 1} repeats check ${checkId}`);

    const evidenceUrls = [...new Set(fix.evidenceUrls.map((u) => normaliseUrl(u)!))];
    kept.push({ checkId, title: fix.title.trim(), why: fix.why.trim(), how: fix.how.trim(), evidenceUrls, source: "llm" });
  });
  return { kept, dropped, byReason };
}
