import { describe, expect, it } from "vitest";
import { CHECKS } from "@/lib/checks/registry";
import { findActionLink, guessSiteType, requestLink } from "@/lib/crawl/discover";
import { fixInputs, TEMPLATES, templateFixList } from "@/lib/fixlist";
import { fixtureAgents, fixtureSnapshot, listFixtures } from "@/lib/fixtures";
import { scanSnapshot } from "@/lib/scan";
import { emergencyClaim, hoursText, phoneInText, serviceAreaText, SERVICE_NA_DETAIL, spacedText, telLinks } from "@/lib/service";
import { detectSiteType } from "@/lib/sitetype";
import { SnapshotSchema, type Snapshot } from "@/lib/snapshot";

// Local service business checks (D-220 to D-225). Invented names, .example hosts and 555-01xx numbers only.
const HOME = "https://alder-falls-hvac.example/";
const NEW = ["B3", "C5", "E5", "E6"];
const doc = (body: string, head = "") => `<!doctype html><html><head>${head}</head><body>${body}</body></html>`;
const ld = (o: object) => `<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", ...o })}</script>`;
const TRADE = { "@type": "HVACBusiness", name: "Alder Falls Heating", telephone: "+1-555-555-0142", areaServed: "Alder Falls", openingHours: "Mo-Fr 08:00-18:00" };
const FORM = '<form><label for="n">Name</label><input id="n" name="name"><label for="p">Phone</label><input id="p" name="phone" type="tel"></form>';

interface P { raw: string; rendered?: string; status?: number }
function snap(home: P, request?: P, extra: Partial<Snapshot> = {}): Snapshot {
  const page = (id: string, url: string, kind: string, p: P) => ({ id, url, kind, status: p.status ?? 200, ttfbMs: 100, rawHtml: p.raw, renderedHtml: p.rendered ?? p.raw });
  return SnapshotSchema.parse({
    url: HOME, fetchedAt: "2026-11-01T00:00:00Z", siteTypeOverride: null, robots: null, sitemap: null, llms: null,
    pages: [page("home", HOME, "home", home), ...(request ? [page("request-1", `${HOME}contact`, "request", request)] : [])], ...extra,
  });
}
const check = (s: Snapshot, id: string) => scanSnapshot({ ...s, siteTypeOverride: s.siteTypeOverride ?? "service" }, { agents: fixtureAgents() }).checks.find((c) => c.id === id)!;

describe("which sites count as a local service business (D-221)", () => {
  const type = (raw: string, rendered = raw) => detectSiteType(snap({ raw, rendered }));
  it("a declared trade type is enough", () => {
    expect(type(doc("<h1>Welcome</h1>", ld(TRADE)))).toEqual({ siteType: "service", source: "jsonld-raw" });
    expect(type(doc("<h1>Welcome</h1>"), doc("<h1>Welcome</h1>", ld(TRADE)))).toEqual({ siteType: "service", source: "jsonld-rendered" });
  });
  it("a generic LocalBusiness needs a trade in its name, title or heading; a restaurant or shop does not count", () => {
    expect(type(doc("", ld({ "@type": "LocalBusiness", name: "Briar Glen Plumbing" }))).siteType).toBe("service");
    expect(type(doc("<h1>Lunch and dinner</h1>", ld({ "@type": "LocalBusiness", name: "Briar Glen Diner" }))).siteType).toBe("other");
    expect(type(doc("<h1>Tables</h1>", ld({ "@type": "Restaurant", name: "Briar Glen Diner" }))).siteType).toBe("other");
  });
  it("wording alone needs a trade name and two of three signs", () => {
    const h1 = "<h1>Garage doors fixed today</h1>";
    expect(type(doc(h1)).siteType).toBe("other");
    expect(type(doc(`${h1}<p>(555) 555-0142</p>`)).siteType).toBe("other");
    expect(type(doc(`${h1}<p>(555) 555-0142</p><p>Serving Alder Falls</p>`))).toEqual({ siteType: "service", source: "service-wording" });
    expect(type(doc(`${h1}<a href="/q">Get a free quote</a><p>Serving Alder Falls</p>`)).siteType).toBe("service");
    expect(type(doc(`<h1>Tax advice</h1><p>(555) 555-0142</p><p>Serving Alder Falls</p><a href="/q">Get a free quote</a>`)).siteType).toBe("other");
  });
  it("a company that sells to the trade does not count", () => {
    for (const h of ["HVAC software for busy teams", "Alder Falls Plumbing Supply", "Roofing Contractors Association"])
      expect(type(doc(`<h1>${h}</h1><a href="tel:+15555550142">Call</a><p>Serving Alder Falls</p><p>Request service</p>`)).siteType, h).toBe("other");
  });
  it("Product and Event data still win, and an override wins over everything", () => {
    const product = ld({ "@type": "Product", name: "Filter" });
    expect(type(doc("", ld(TRADE) + product)).siteType).toBe("ecommerce");
    expect(type(doc("", ld(TRADE) + ld({ "@type": "Event", name: "Open day" }))).siteType).toBe("event");
    expect(detectSiteType(snap({ raw: doc("", ld(TRADE)) }, undefined, { siteTypeOverride: "other" })).siteType).toBe("other");
  });
  it("the crawler's guess follows the same order", () => {
    const trade = doc("", ld(TRADE));
    expect(guessSiteType(trade, [`${HOME}products/filter`])).toBe("service");
    expect(guessSiteType(doc("", ld(TRADE) + ld({ "@type": "Product" })), [])).toBe("ecommerce");
    expect(guessSiteType(doc("<h1>Plumbing</h1><p>(555) 555-0142. Serving Alder Falls</p>"), [`${HOME}about`])).toBe("service");
    expect(guessSiteType(doc("<h1>Plumbing</h1><p>(555) 555-0142. Serving Alder Falls</p>"), [`${HOME}products/filter`])).toBe("ecommerce");
  });
});

describe("the new checks are N/A everywhere else", () => {
  it.each(listFixtures().filter((n) => !n.endsWith("-service")))("%s: B3, C5, E5 and E6 are N/A and say why", (name) => {
    const card = scanSnapshot(fixtureSnapshot(name), { agents: fixtureAgents() });
    for (const id of NEW) expect(card.checks.find((c) => c.id === id), id).toMatchObject({ status: "not-applicable", evidence: [{ detail: SERVICE_NA_DETAIL }] });
  });
  it("only these four checks are service-only, and a service site is not scored on cart, product or event checks", () => {
    expect(CHECKS.filter((c) => c.appliesTo !== "all" && c.appliesTo.includes("service")).map((c) => c.id).sort()).toEqual(NEW);
  });
  it("B3, E5 and E6 are N/A when the pages were not rendered", () => {
    const s = snap({ raw: doc(FORM) }, undefined, { rendered: false });
    for (const id of ["B3", "E5", "E6"]) expect(check(s, id).status, id).toBe("not-applicable");
  });
});

describe("C5 local business data", () => {
  const c5 = (raw: string, rendered = raw, request?: P) => check(snap({ raw, rendered }, request), "C5");
  it("pass: name, telephone, address or areaServed, and hours in either form", () => {
    expect(c5(doc("", ld(TRADE))).status).toBe("pass");
    const { areaServed: _a, openingHours: _o, ...rest } = TRADE;
    void _a; void _o;
    expect(c5(doc("", ld({ ...rest, "@type": "LocalBusiness", address: { "@type": "PostalAddress" }, openingHoursSpecification: [{ opens: "08:00" }] }))).status).toBe("pass");
  });
  it("partial: names what is missing, or data only after JavaScript", () => {
    const r = c5(doc("", ld({ "@type": "Plumber", name: "Briar Glen Plumbing" })));
    expect(r).toMatchObject({ status: "partial", evidence: [{ detail: "LocalBusiness missing: telephone, address or areaServed, opening hours", passed: false }] });
    expect(c5(doc(""), doc("", ld(TRADE))).status).toBe("partial");
  });
  it("reads the request page when only that page has the data; fail when none has", () => {
    expect(c5(doc(""), doc(""), { raw: doc("", ld(TRADE)) }).status).toBe("pass");
    expect(c5(doc("", ld({ "@type": "Organization", name: "x" }))).status).toBe("fail");
  });
  it("C4 accepts a trade type as Organization data on a service site only (D-223)", () => {
    const s = snap({ raw: doc("", ld(TRADE)) });
    expect(check(s, "C4").status).toBe("pass");
    expect(check({ ...s, siteTypeOverride: "other" }, "C4").status).toBe("fail");
  });
});

describe("E5 phone", () => {
  const e5 = (raw: string, rendered = raw, request?: P) => check(snap({ raw, rendered }, request), "E5");
  it("pass: a tel: link in the HTML as served", () => expect(e5(doc('<a href="tel:+15555550142">Call</a>')).status).toBe("pass"));
  it("partial: plain text, only after JavaScript, only on the request page, or only in structured data", () => {
    for (const r of [
      e5(doc("<p>Call 555-555-0142</p>")),
      e5(doc(""), doc('<a href="tel:5555550142">Call</a>')),
      e5(doc(""), doc(""), { raw: doc('<a href="tel:5555550142">Call</a>') }),
      e5(doc("", ld(TRADE))),
    ]) expect(r.status, r.evidence[0]!.detail).toBe("partial");
  });
  it("fail: only inside an image, or an empty tel: link", () => {
    expect(e5(doc('<img src="/phone.png">')).status).toBe("fail");
    expect(e5(doc('<a href="tel:">Call</a>')).status).toBe("fail");
  });
});

describe("E6 service request", () => {
  const e6 = (home: string, request?: P) => check(snap({ raw: doc(home) }, request), "E6");
  const LINK = '<a href="/contact">Contact us</a>';
  it("pass: a labelled form on the home page or on the linked page", () => {
    expect(e6(FORM).status).toBe("pass");
    expect(e6(LINK, { raw: doc(FORM) }).status).toBe("pass");
  });
  it("partial: unlabelled fields, or a linked page with no form", () => {
    expect(e6(LINK, { raw: doc('<form><input name="name"><textarea name="job"></textarea></form>') })).toMatchObject({ status: "partial", evidence: [{ detail: "request form found, but only 0 of its 2 fields have labels" }] });
    expect(e6(LINK, { raw: doc("<p>Write to us</p>") }).status).toBe("partial");
  });
  it("fail: CAPTCHA, forced account, an error page, or no way to ask at all", () => {
    expect(e6(LINK, { raw: doc(`${FORM}<div class="h-captcha"></div>`) }).status).toBe("fail");
    expect(e6(LINK, { raw: doc(FORM.replace("</form>", '<input type="password" aria-label="Password"></form>')) }).status).toBe("fail");
    expect(e6(LINK, { raw: doc('<form><input type="email"><input type="password"></form>') }).status).toBe("fail");
    expect(e6(LINK, { raw: doc("gone"), status: 404 }).status).toBe("fail");
    expect(e6("<p>Hello</p>").status).toBe("fail");
  });
  it("a sign-in box beside the request form is not a forced account", () => {
    expect(e6(LINK, { raw: doc(`<form><input name="user"><input type="password"></form>${FORM}`) }).status).toBe("pass");
  });
  it("newsletter and search boxes are not request forms", () => {
    expect(e6('<form><input type="email" name="email"></form><form role="search"><input name="q"><input name="zip"></form>').status).toBe("fail");
  });
  it("N/A, never fail, when the form could not be read: page not fetched, on another site, or in a frame", () => {
    expect(e6(LINK).status).toBe("not-applicable");
    expect(e6('<a href="https://booking.example/x">Book online</a>').status).toBe("not-applicable");
    expect(e6(LINK, { raw: doc('<iframe src="https://forms.example/f"></iframe>') }).status).toBe("not-applicable");
    expect(e6(LINK, { raw: doc('<iframe src="https://www.google.com/maps/embed"></iframe>') }).status).toBe("partial");
  });
});

describe("B3 service area and hours", () => {
  const b3 = (raw: string, rendered = raw) => check(snap({ raw: doc(raw), rendered: doc(rendered) }), "B3");
  const BOTH = "<p>Serving Alder Falls</p><p>Mon-Fri 8am-6pm</p>";
  it("pass, partial and fail", () => {
    expect(b3(BOTH).status).toBe("pass");
    expect(b3("<p>Serving Alder Falls</p>").status).toBe("partial");
    expect(b3("<div id=root></div>", BOTH).status).toBe("partial");
    expect(b3('<nav><a href="/a">Service area</a> <a href="/b">Contact</a></nav>').status).toBe("fail");
  });
  it("an emergency claim must say when; it lowers a pass to partial and never causes a fail", () => {
    expect(b3(`${BOTH}<p>We offer emergency service.</p>`).status).toBe("partial");
    expect(b3(`${BOTH}<p>Emergency repairs nights and weekends.</p>`).status).toBe("pass");
    expect(b3(`${BOTH}<p>Emergency repairs, 24/7.</p>`).status).toBe("pass");
  });
});

describe("text readers", () => {
  it("service area", () => {
    for (const t of ["Proudly serving homeowners in Alder Falls", "Proudly Serving Homeowners In Alder Falls", "We serve the greater Alder Falls area", "Service areas: Alder Falls, Briar Glen", "Areas we serve Alder Falls", "within 30 miles of town"]) expect(serviceAreaText(t), t).not.toBeNull();
    for (const t of ["Serving You Since 1998", "Serving Our Community Since 1998", "Service Area Contact Us", "Serving families since 1985", "We serve. Alder"]) expect(serviceAreaText(t), t).toBeNull();
  });
  it("hours", () => {
    for (const t of ["Monday to Friday, 8 am to 6 pm", "Mon-Fri: 8-5", "Open 24/7", "8:00 to 17:00 weekdays", "24-hour service"]) expect(hoursText(t), t).not.toBeNull();
    for (const t of ["Call us Monday", "Founded in 1998", "Hours: see the sign"]) expect(hoursText(t), t).toBeNull();
  });
  it("phones", () => {
    expect(phoneInText("Call (555) 555-0142 today")).toBe("(555) 555-0142");
    expect(phoneInText("+44 20 7946 0000")).not.toBeNull();
    for (const t of ["2026-10-20", "Licence 1234567890123", "$1,200.00", "ZIP 55501-0142"]) expect(phoneInText(t), t).toBeNull();
    expect(telLinks('<a href="TEL:%20555-555-0142;ext=2">x</a>')).toEqual(["555-555-0142"]);
  });
  it("emergency wording and element spacing", () => {
    expect(emergencyClaim("Know where your emergency shut-off is")).toBeNull();
    expect(spacedText("<h2>Areas we serve</h2><p>Alder Falls</p><script>x</script>")).toBe("Areas we serve Alder Falls");
  });
  it("request link: request wording, then request address, then contact, then another site; never the home page itself", () => {
    const at = (h: string) => requestLink(h, HOME);
    expect(at('<a href="/contact">Contact</a><a href="/go">Schedule service</a>')?.url).toBe(`${HOME}go`);
    expect(at('<a href="/contact">Contact</a><a href="/get-a-quote">Prices</a>')?.url).toBe(`${HOME}get-a-quote`);
    expect(at('<a href="https://b.example/">Book online</a><a href="/contact">Contact</a>')).toMatchObject({ url: `${HOME}contact`, sameSite: true });
    expect(at('<a href="#contact">Contact us</a><a href="/blog/how-to-schedule">Tips</a>')).toBeNull();
    expect(findActionLink("service", [{ url: HOME, html: '<a href="https://b.example/">Book online</a>' }])).toBeNull();
    expect(findActionLink("other", [{ url: HOME, html: '<a href="/contact">Contact</a>' }])).toBeNull();
  });
});

describe("fix list", () => {
  it("every check has a template, and the poor service site gets one fix per problem", () => {
    expect(Object.keys(TEMPLATES).sort()).toEqual(CHECKS.map((c) => c.id).sort());
    const card = scanSnapshot(fixtureSnapshot("poor-service"), { agents: fixtureAgents() });
    const ids = templateFixList(card).items.map((i) => i.checkId);
    expect(ids.slice().sort()).toEqual(fixInputs(card).map((i) => i.checkId).sort());
    expect(ids).toEqual(expect.arrayContaining(NEW));
    expect(ids[0]).toBe("C5");
  });
});
