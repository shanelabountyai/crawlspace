import { nodesOfType, present } from "../html";
import { LOCAL_BUSINESS_TYPES, phoneInText, SERVICE_NA_DETAIL, spacedText, telLinks } from "../service";
import type { CheckDefinition } from "./types";

export const e5PhoneLink: CheckDefinition = {
  id: "E5",
  category: "E",
  title: "Phone number is a real, readable link",
  appliesTo: ["service"],
  naDetail: SERVICE_NA_DETAIL,
  needsRendered: true,
  run({ home, snapshot }) {
    const url = home.url;
    const tel = telLinks(home.rawHtml)[0];
    if (tel) return { status: "pass", evidence: [{ url, detail: `phone link to ${tel} is in the page as the server sends it`, technical: "a tel: link in the raw HTML", passed: true }] };
    const partial = (detail: string, at = url) => ({ status: "partial" as const, evidence: [{ url: at, detail, technical: "looked for a tel: link in the raw HTML of the home page", passed: false }] });
    const text = phoneInText(spacedText(home.rawHtml));
    if (text) return partial(`phone number ${text} is plain text, not a phone link`);
    if (telLinks(home.renderedHtml).length > 0 || phoneInText(spacedText(home.renderedHtml))) return partial("the phone number appears only after JavaScript runs");
    const other = snapshot.pages.find((p) => p.kind === "request" && (telLinks(p.rawHtml).length > 0 || phoneInText(spacedText(p.rawHtml))));
    if (other) return partial("the phone number is on this page but not on the home page", other.url);
    if (nodesOfType(home.rawHtml, LOCAL_BUSINESS_TYPES).some((n) => present(n.telephone))) return partial("the phone number is only in the structured data, not on the page");
    return { status: "fail", evidence: [{ url, detail: "no phone number found in the home page's text or links (a number inside an image cannot be read)", passed: false }] };
  },
};
