import { nodesOfType } from "../html";
import { LOCAL_BUSINESS_TYPES } from "../service";
import type { CheckDefinition } from "./types";

const ORG_TYPES = ["Organization", "Corporation", "LocalBusiness", "OnlineStore", "OnlineBusiness", "Store", "NGO", "EducationalOrganization"];

export const c4Organization: CheckDefinition = {
  id: "C4",
  category: "C",
  title: "Organization is described in structured data",
  appliesTo: "all",
  run({ snapshot, siteType }) {
    // schema.org: every LocalBusiness type is an Organization, so a service site that says "Plumber" has said who it is.
    // Only for service sites: the list every other site is scored with does not change (D-223).
    const types = siteType === "service" ? [...ORG_TYPES, ...LOCAL_BUSINESS_TYPES] : ORG_TYPES;
    const raw = snapshot.pages.find((p) => nodesOfType(p.rawHtml, types).length > 0);
    if (raw) return { status: "pass", evidence: [{ url: raw.url, detail: "Organization data is in the page as the server sends it", technical: "Organization JSON-LD in the raw HTML" }] };
    const rendered = snapshot.pages.find((p) => nodesOfType(p.renderedHtml, types).length > 0);
    if (rendered) return { status: "partial", evidence: [{ url: rendered.url, detail: "Organization JSON-LD appears only after JavaScript runs" }] };
    return { status: "fail", evidence: [{ detail: "no Organization JSON-LD on any page" }] };
  },
};
