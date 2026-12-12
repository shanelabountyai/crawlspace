import { collapse, nodesOfType, parse } from "../html";
import type { Snapshot } from "../snapshot";
import { compact, labelOf, registrableDomain } from "./domains";
import type { BrandSource } from "./types";

/** The same Organization types check C4 looks for (src/lib/checks/c4-organization.ts); copied so that check is untouched. */
const ORG_TYPES = ["Organization", "Corporation", "LocalBusiness", "OnlineStore", "OnlineBusiness", "Store", "NGO", "EducationalOrganization"];
export const MAX_BRAND_LENGTH = 100;

/**
 * A usable brand name: control, format and other invisible characters removed (bidi overrides, zero-width), whitespace
 * collapsed, at most MAX_BRAND_LENGTH characters, with at least one letter or digit.
 */
export function normaliseBrand(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const b = collapse(input.replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cn}]/gu, " "));
  if (!b || b.length > MAX_BRAND_LENGTH || !/[\p{L}\p{N}]/u.test(b)) return null;
  return b;
}

/** "Brindlewood | Home goods" → "Brindlewood": the title up to its first separator. */
export function titleBrand(title: string): string {
  return collapse(title).split(/\s+[|\-–—:·•]\s+|\s*[|·•]\s*/)[0] ?? "";
}

const TITLE_SEPARATORS = /\s+[|\-–—:·•]\s+|\s*[|·•]\s*/;

/**
 * The part of a home page title that names the site: the first part that shares at least 3 letters or digits with
 * the domain's label ("Home | Brindlewood" on brindlewood.test → "Brindlewood"), or null. A title whose parts all
 * miss the domain ("Home", "Welcome", "Shop") is not a brand name: asking about "Home" would list every site with
 * "home" in its address (review 2026-12-12, D-191).
 */
export function titleBrandFor(title: string, domainLabel: string): string | null {
  const label = compact(domainLabel);
  if (label.length < 3) return null;
  for (const part of collapse(title).split(TITLE_SEPARATORS)) {
    const p = compact(part);
    if (p.length >= 3 && (p.includes(label) || label.includes(p))) return part;
  }
  return null;
}

/**
 * PRD-08 requirement 2: Organization JSON-LD `name`, else `og:site_name`, else the home page title up to the first
 * separator, else the domain's label. Read from the home page as the server sent it, then as rendered. The title is
 * used only when one of its parts matches the domain (D-191).
 */
export function brandFromSnapshot(snapshot: Snapshot): { brand: string; source: BrandSource } {
  const home = snapshot.pages.find((p) => p.kind === "home") ?? snapshot.pages[0]!;
  for (const html of [home.rawHtml, home.renderedHtml]) {
    for (const n of nodesOfType(html, ORG_TYPES)) {
      const b = normaliseBrand(n.name);
      if (b) return { brand: b, source: "jsonld" };
    }
  }
  for (const html of [home.rawHtml, home.renderedHtml]) {
    const b = normaliseBrand(parse(html)('meta[property="og:site_name"]').attr("content"));
    if (b) return { brand: b, source: "og" };
  }
  let host = "";
  try {
    host = new URL(snapshot.url).hostname;
  } catch {
    host = "";
  }
  const reg = registrableDomain(host);
  if (reg) {
    for (const html of [home.rawHtml, home.renderedHtml]) {
      const b = normaliseBrand(titleBrandFor(parse(html)("title").first().text(), labelOf(reg)));
      if (b) return { brand: b, source: "title" };
    }
  }
  return { brand: reg ? labelOf(reg) : host || "this site", source: "domain" };
}
