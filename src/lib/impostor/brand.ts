import { collapse, nodesOfType, parse } from "../html";
import type { Snapshot } from "../snapshot";
import { labelOf, registrableDomain } from "./domains";
import type { BrandSource } from "./types";

/** The same Organization types check C4 looks for (src/lib/checks/c4-organization.ts); copied so that check is untouched. */
const ORG_TYPES = ["Organization", "Corporation", "LocalBusiness", "OnlineStore", "OnlineBusiness", "Store", "NGO", "EducationalOrganization"];
export const MAX_BRAND_LENGTH = 100;

/** A usable brand name: whitespace collapsed, at most MAX_BRAND_LENGTH characters, with at least one letter or digit. */
export function normaliseBrand(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const b = collapse(input);
  if (!b || b.length > MAX_BRAND_LENGTH || !/[\p{L}\p{N}]/u.test(b)) return null;
  return b;
}

/** "Brindlewood | Home goods" → "Brindlewood": the title up to its first separator. */
export function titleBrand(title: string): string {
  return collapse(title).split(/\s+[|\-–—:·•]\s+|\s*[|·•]\s*/)[0] ?? "";
}

/**
 * PRD-08 requirement 2: Organization JSON-LD `name`, else `og:site_name`, else the home page title up to the first
 * separator, else the domain's label. Read from the home page as the server sent it, then as rendered.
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
  for (const html of [home.rawHtml, home.renderedHtml]) {
    const b = normaliseBrand(titleBrand(parse(html)("title").first().text()));
    if (b) return { brand: b, source: "title" };
  }
  let host = "";
  try {
    host = new URL(snapshot.url).hostname;
  } catch {
    host = "";
  }
  const reg = registrableDomain(host);
  return { brand: reg ? labelOf(reg) : host || "this site", source: "domain" };
}
