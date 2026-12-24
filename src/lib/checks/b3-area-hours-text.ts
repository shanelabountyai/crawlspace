import { emergencyClaim, hoursText, serviceAreaText, SERVICE_NA_DETAIL, spacedText } from "../service";
import type { CheckDefinition, Evidence } from "./types";

export const b3AreaHoursText: CheckDefinition = {
  id: "B3",
  category: "B",
  title: "Service area and hours are stated in text",
  label: "heuristic",
  appliesTo: ["service"],
  naDetail: SERVICE_NA_DETAIL,
  needsRendered: true,
  run({ home, snapshot }) {
    const pages = [home, ...snapshot.pages.filter((p) => p.kind === "request" && p.status < 400)].map((p) => ({
      url: p.url,
      raw: spacedText(p.rawHtml, { skipNav: true }),
      rendered: spacedText(p.renderedHtml, { skipNav: true }),
    }));
    const evidence: Evidence[] = [];
    const grade = (what: string, find: (text: string) => string | null): "full" | "some" | "none" => {
      for (const p of pages) {
        const hit = find(p.raw);
        if (hit) {
          evidence.push({ url: p.url, detail: `${what} stated in text: "${hit}"`, passed: true });
          return "full";
        }
      }
      for (const p of pages) {
        const hit = find(p.rendered);
        if (hit) {
          evidence.push({ url: p.url, detail: `${what} appears only after JavaScript runs: "${hit}"`, passed: false });
          return "some";
        }
      }
      evidence.push({ url: home.url, detail: `no ${what} found in the text of the ${pages.length === 1 ? "page" : `${pages.length} pages`} read`, passed: false });
      return "none";
    };
    const grades = [grade("service area", serviceAreaText), grade("opening hours", hoursText)];
    // Emergency service is only judged when the site claims it. It can take a pass down to partial, never cause a fail.
    const claim = emergencyClaim(pages.map((p) => p.rendered).join(" . "));
    if (claim) {
      evidence.push(
        claim.when
          ? { url: home.url, detail: `emergency service is offered ("${claim.claim}") and the text says when: "${claim.when}"`, passed: true }
          : { url: home.url, detail: `emergency service is offered ("${claim.claim}") but the text does not say when it is available`, passed: false },
      );
    }
    if (grades.every((g) => g === "none")) return { status: "fail", evidence };
    return { status: grades.every((g) => g === "full") && (!claim || claim.when) ? "pass" : "partial", evidence };
  },
};
