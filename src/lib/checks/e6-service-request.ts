import { requestLink } from "../crawl/discover";
import { parse, type Doc } from "../html";
import { SERVICE_NA_DETAIL } from "../service";
import type { Page } from "../snapshot";
import { FIELDS, isLabelled } from "./e2-form-labels";
import { asksForAccount } from "./e3-guest-path";
import { captchaMarker } from "./e4-captcha-first-step";
import type { CheckDefinition, CheckOutcome } from "./types";

const CONTACT_FIELD = /name|phone|tel|e-?mail|message|comment|address|zip|postal|service|detail|describe/i;
/** Frames that are never a request form. */
const OTHER_FRAME = /google\.[a-z.]+\/maps|maps\.google|youtube|vimeo|googletagmanager|recaptcha|hcaptcha|turnstile|doubleclick|facebook\.com\/(?:plugins|tr)/i;

/** A form for asking for service: two or more fields, at least one about the person or the job. Not a search, newsletter or sign-in box. */
function requestForm($: Doc) {
  const scopes = $("form").length > 0 ? $("form").toArray() : $("body").toArray();
  const fits = scopes.filter((f) => {
    const fields = $(f).find(FIELDS).not('[type="password"], [type="search"], [type="checkbox"], [type="radio"]').toArray();
    if ($(f).attr("role") === "search" || fields.length < 2) return false;
    return fields.some((el) => CONTACT_FIELD.test([$(el).attr("name"), $(el).attr("id"), $(el).attr("type"), $(el).attr("aria-label")].join(" ")) || el.tagName === "textarea");
  });
  // A form without a password box wins over a sign-up form on the same page.
  return fits.find((f) => $(f).find('input[type="password"]').length === 0) ?? fits[0] ?? null;
}

/** Judge the request form on one page; null when the page has none. Same label, account and CAPTCHA rules as E2, E3 and E4. */
function judge(page: Page): CheckOutcome | null {
  const $ = parse(page.renderedHtml);
  const form = requestForm($);
  if (!form) return null;
  const url = page.url;
  const formHtml = $.html(form);
  const blockers: string[] = [];
  if (asksForAccount(formHtml).password && !asksForAccount(page.renderedHtml).guest) blockers.push("the request form asks for a password");
  const captcha = captchaMarker(page);
  if (captcha) blockers.push(`${captcha} on the page with the request form`);
  if (blockers.length) return { status: "fail", evidence: blockers.map((detail) => ({ url, detail, passed: false })) };
  const fields = $(form).find(FIELDS).toArray();
  const labelled = fields.filter((el) => isLabelled($, el)).length;
  if (labelled < fields.length) return { status: "partial", evidence: [{ url, detail: `request form found, but only ${labelled} of its ${fields.length} fields have labels`, passed: false }] };
  return { status: "pass", evidence: [{ url, detail: `request form with ${fields.length} labelled fields, no account and no CAPTCHA`, passed: true }] };
}

export const e6ServiceRequest: CheckDefinition = {
  id: "E6",
  category: "E",
  title: "Service can be requested through a form",
  label: "heuristic",
  appliesTo: ["service"],
  naDetail: SERVICE_NA_DETAIL,
  needsRendered: true,
  run({ home, snapshot }) {
    const page = snapshot.pages.find((p) => p.kind === "request");
    const ok = page && page.status < 400 ? page : undefined;
    const judged = [judge(home), ok ? judge(ok) : null].filter((o): o is CheckOutcome => o !== null);
    // One usable form is enough, so the better of the two counts.
    const best = (["pass", "partial", "fail"] as const).map((s) => judged.find((o) => o.status === s)).find(Boolean);
    if (best) return best;

    const one = (status: CheckOutcome["status"], url: string, detail: string): CheckOutcome => ({ status, evidence: [{ url, detail, ...(status === "not-applicable" ? {} : { passed: false }) }] });
    if (page && !ok) return one("fail", page.url, `the page linked for requests answers HTTP ${page.status}`);
    if (ok) {
      const $ = parse(ok.renderedHtml);
      if (asksForAccount(ok.renderedHtml).password) return one("fail", ok.url, "the page linked for requests asks for a sign-in and shows no request form");
      const framed = $("iframe[src]").toArray().some((f) => !OTHER_FRAME.test($(f).attr("src") ?? ""));
      // The scan never opens frames, so what is inside one is unknown: not judged rather than failed.
      if (framed) return one("not-applicable", ok.url, "the request page shows its form in an embedded frame, which this scan does not open, so the form was not judged");
      return one("partial", ok.url, "the home page links here for requests, but no request form was found on the page (a form loaded by another company's script would not be seen)");
    }
    const link = requestLink(home.renderedHtml, home.url);
    if (link) return one("not-applicable", home.url, `the home page links to "${link.text || link.url}" for requests, but that page was not read in this scan, so its form was not judged`);
    return one("fail", home.url, "no contact, quote or booking form, or link to one, found on the home page");
  },
};
