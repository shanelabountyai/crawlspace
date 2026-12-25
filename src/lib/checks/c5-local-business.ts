import { nodesOfType, present } from "../html";
import { LOCAL_BUSINESS_TYPES, SERVICE_NA_DETAIL } from "../service";
import { completeness } from "./completeness";
import type { CheckDefinition } from "./types";

export const c5LocalBusiness: CheckDefinition = {
  id: "C5",
  category: "C",
  title: "Local business data is complete",
  appliesTo: ["service"],
  naDetail: SERVICE_NA_DETAIL,
  run({ home, snapshot }) {
    // One page is enough: the home page, unless only another page carries the data (often the contact page).
    const has = (html: string) => nodesOfType(html, LOCAL_BUSINESS_TYPES).length > 0;
    const page = [home, ...snapshot.pages].find((p) => has(p.rawHtml) || has(p.renderedHtml)) ?? home;
    return completeness([page], LOCAL_BUSINESS_TYPES, "LocalBusiness", {
      name: (n) => n.name,
      telephone: (n) => n.telephone,
      "address or areaServed": (n) => (present(n.address) ? n.address : n.areaServed),
      "opening hours": (n) => (present(n.openingHoursSpecification) ? n.openingHoursSpecification : n.openingHours),
    });
  },
};
