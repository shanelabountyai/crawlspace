import { nodesOfType } from "./html";
import { declaresTrade, readsAsTrade } from "./service";
import type { SiteType, Snapshot } from "./snapshot";

export const PRODUCT_TYPES = ["Product", "ProductGroup", "Offer", "AggregateOffer"] as const;
export const EVENT_TYPES = [
  "Event", "BusinessEvent", "EducationEvent", "ExhibitionEvent", "Festival", "MusicEvent",
  "SocialEvent", "SportsEvent", "TheaterEvent", "ComedyEvent", "SaleEvent",
] as const;

export interface SiteTypeResult {
  siteType: SiteType;
  source: "override" | "jsonld-raw" | "jsonld-rendered" | "page-kinds" | "service-wording" | "default";
}

export function detectSiteType(s: Snapshot): SiteTypeResult {
  if (s.siteTypeOverride) return { siteType: s.siteTypeOverride, source: "override" };
  for (const [view, source] of [["rawHtml", "jsonld-raw"], ["renderedHtml", "jsonld-rendered"]] as const) {
    const hasEvent = s.pages.some((p) => nodesOfType(p[view], EVENT_TYPES).length > 0);
    const hasProduct = s.pages.some((p) => nodesOfType(p[view], PRODUCT_TYPES).length > 0);
    if (hasProduct && !hasEvent) return { siteType: "ecommerce", source };
    if (hasEvent && !hasProduct) return { siteType: "event", source };
    if (hasEvent && hasProduct) {
      // Event pages often embed an Offer; the Event node is the stronger signal.
      return { siteType: "event", source };
    }
  }
  // Local service business (D-221). A declared trade comes before the guess from URLs, wording after it, and Product or
  // Event data above always wins, so every site those rules already placed stays where it was.
  const home = s.pages.find((p) => p.kind === "home")!;
  if (declaresTrade(home.rawHtml)) return { siteType: "service", source: "jsonld-raw" };
  if (declaresTrade(home.renderedHtml)) return { siteType: "service", source: "jsonld-rendered" };
  const kinds = new Set(s.pages.map((p) => p.kind));
  if (kinds.has("product") || kinds.has("cart")) return { siteType: "ecommerce", source: "page-kinds" };
  if (kinds.has("event") || kinds.has("registration")) return { siteType: "event", source: "page-kinds" };
  if (readsAsTrade(home.rawHtml) || readsAsTrade(home.renderedHtml)) return { siteType: "service", source: "service-wording" };
  return { siteType: "other", source: "default" };
}
