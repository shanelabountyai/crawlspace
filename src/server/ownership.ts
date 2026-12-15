import { OWNERSHIP_VERSION, parseOwnershipAnswers, type OwnershipRecord } from "@/lib/ownership";
import { OWNERSHIP_FORM_TEXT } from "@/lib/report/words";

/**
 * The one switch for PRD-09 (the ownership questionnaire). Unset, or anything but "1": the form offers no
 * questionnaire, the scan route ignores ownership fields, the report, the public JSON and the PDF show no ownership
 * section, and the PDF gate sends HubSpot exactly what it sent before. The pages and the scan route read it per
 * request; the store reads it once when the service starts (`getScanService`), like CRAWLSPACE_HUBSPOT_ENABLED (D-36).
 * So it takes effect with a restart, not a rebuild. Name only in the docs; no value is set
 * anywhere in the repository (render.yaml is untouched).
 */
export const OWNERSHIP_FLAG = "CRAWLSPACE_OWNERSHIP_ENABLED";

export function ownershipEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env[OWNERSHIP_FLAG]?.trim() === "1";
}

export type OwnershipFormResult = { ok: true; record?: OwnershipRecord } | { ok: false; error: string };

/**
 * The scan route's ownership fields. JSON: `ownership` is an object of answers (question id → 0 to 3). A plain form
 * post: the box `ownership=yes` and one radio group per question (`answers` is built from them by the route).
 * Anything else, or the flag off, is "not answered" and the scan is exactly as before. Ticked but incomplete → one
 * fixed sentence, never the visitor's own words (as D-61).
 */
export function ownershipRequestFrom(enabled: boolean, fields: { ownership?: unknown; answers?: unknown }): OwnershipFormResult {
  if (!enabled) return { ok: true };
  const o = fields.ownership;
  let raw: unknown;
  if (o === "yes") raw = fields.answers;
  else if (o !== null && typeof o === "object") raw = o;
  else return { ok: true };
  const parsed = parseOwnershipAnswers(raw);
  if (!parsed.ok) return { ok: false, error: OWNERSHIP_FORM_TEXT.incomplete };
  return { ok: true, record: { version: OWNERSHIP_VERSION, answers: parsed.answers } };
}
