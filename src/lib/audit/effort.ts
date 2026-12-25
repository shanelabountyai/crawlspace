/**
 * Which part of the fix plan a finding goes in (D-214). A judgement about the kind of change, not a measurement and
 * not an estimate for a given site: "quick" is one file, tag, label or setting; "larger" touches page templates,
 * server rendering, the cart or registration flow, or infrastructure. Shane edits this table.
 * B3, C5, E5 and E6 (the service-business checks, D-220 to D-225) were placed at merge (D-226).
 */
export type Effort = "quick" | "larger";

export const EFFORT: Readonly<Record<string, Effort>> = {
  A1: "quick", // publish robots.txt
  A2: "quick", // edit robots.txt rules
  A3: "quick", // publish or regenerate the sitemap
  A4: "larger", // firewall or bot-protection rules, usually with a security owner
  B1: "larger", // server-side rendering of key facts
  B2: "larger", // server-side rendering of the main content
  B3: "quick", // state the service area and hours in text on the home page
  C1: "larger", // structured data in page templates
  C2: "larger", // Product and Offer data on every product page
  C3: "larger", // Event data on every event page
  C4: "quick", // one Organization block on the home page
  C5: "quick", // one LocalBusiness block on the home page
  D1: "quick", // publish llms.txt
  D2: "quick", // four meta tags on the home page
  E1: "larger", // the primary action's markup in the page template
  E2: "quick", // labels on form fields
  E3: "larger", // a guest path in the cart or registration flow
  E4: "larger", // move the CAPTCHA in the cart or registration flow
  E5: "quick", // make the phone number a tel: link
  E6: "larger", // a request form without an account or a CAPTCHA
  F1: "larger", // caching and slow server work
  F2: "larger", // take data and scripts out of the HTML
};

export function effortOf(checkId: string): Effort {
  const e = EFFORT[checkId];
  if (!e) throw new Error(`no effort group for check ${checkId}`);
  return e;
}
