import { z } from "zod";
import serviceJson from "../../rules/service-business.json";
import { collapse, nodesOfType, parse, type JsonLdNode } from "./html";

/**
 * What tells a local service business (HVAC, plumbing, electrical and similar) from any other site, and the small text
 * readers its checks share (D-220, D-221). Pure functions over HTML; the word and type lists are data in
 * rules/service-business.json.
 */
const RulesSchema = z
  .object({ version: z.number().int(), tradeTypes: z.array(z.string().min(1)).min(1), localBusinessTypes: z.array(z.string().min(1)).min(1), tradeWords: z.array(z.string().min(1)).min(1), notTradeWords: z.array(z.string().min(1)).min(1) })
  .passthrough();
const RULES = RulesSchema.parse(serviceJson);

/** schema.org types that say "this is a home-service trade" without any other sign. */
export const TRADE_TYPES: readonly string[] = RULES.tradeTypes;
/** Every type C5 reads: the generic ones plus the trades. */
export const LOCAL_BUSINESS_TYPES: readonly string[] = [...RULES.localBusinessTypes, ...RULES.tradeTypes];

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const wholeWords = (words: string[]) => new RegExp(`(?<![\\w-])(?:${words.map(escape).join("|")})(?![\\w-])`, "i");
const TRADE_RE = wholeWords(RULES.tradeWords);
const NOT_TRADE_RE = wholeWords(RULES.notTradeWords);

const SKIP_TAGS = new Set(["script", "style", "noscript", "template", "svg"]);

/**
 * Body text with a space between elements, so "<h2>Areas we serve</h2><p>Alder Falls" does not run together.
 * `visibleText` (html.ts) joins without one; it feeds existing scores, so it is left as it is. Menus are left out on
 * request: a "Service area" menu item is a link, not a statement.
 */
export function spacedText(html: string, opts: { skipNav?: boolean } = {}): string {
  const out: string[] = [];
  const body = parse(html)("body")[0];
  const stack: unknown[] = body ? [body] : [];
  while (stack.length) {
    const n = stack.pop() as { type: string; name?: string; data?: string; children?: unknown[] };
    if (n.type === "text") out.push(n.data ?? "");
    else if (n.children && !(n.name && (SKIP_TAGS.has(n.name) || (opts.skipNav && n.name === "nav")))) {
      for (let i = n.children.length - 1; i >= 0; i--) stack.push(n.children[i]);
    }
  }
  return collapse(out.join(" "));
}

/** Numbers behind `tel:` links, as written in the href. An empty or too short number does not count. */
export function telLinks(html: string): string[] {
  const $ = parse(html);
  return $("a[href]")
    .map((_, el) => ($(el).attr("href") ?? "").trim())
    .get()
    .filter((h) => /^tel:/i.test(h))
    .map((h) => h.slice(4).replace(/%20/g, " ").replace(/;.*$/, "").trim())
    .filter((n) => n.replace(/\D/g, "").length >= 7);
}

/** North American formats, or any number written with a leading + and country code. */
const PHONE_RE = /(?<![\d-])(?:\+?1[\s.-]?)?(?:\(\d{3}\)\s?|\d{3}[\s.-])\d{3}[\s.-]\d{4}(?![\d-])|(?<!\d)\+\d{1,3}(?:[\s.-]?\(?\d{1,4}\)?){2,5}(?!\d)/;
export function phoneInText(text: string): string | null {
  return PHONE_RE.exec(text)?.[0].trim() ?? null;
}

// "serving homes in Alder Falls", "we serve the greater Alder Falls area", "Service area: Alder Falls", "within 30 miles of".
// A place is only recognised by its capital letter, on the same sentence; "Serving You Since 1998" is not a place.
const NOT_PLACE = "(?!(?:You|Your|Our|Us|Families|Homeowners|Customers|Since|With|All|Community|Contact|About|Home|Call|Services?|Reviews?|Blog|Careers|Areas?|We|Request|Schedule|Book|Get|Free|FAQ|Menu)\\b)";
/** Words that may stand between "serving" and the place in a heading written in capitals. */
const FILLER = "Homeowners|Homes|Families|Residents|Customers|Businesses|And|In|The|Of|Our|Your|All|Greater";
const AREA_RES = [
  new RegExp(`\\b(?:[Ss]erv(?:ing|es?)|SERVING)\\s+(?:(?:[a-z][a-z'&,-]*|&|${FILLER})\\s+){0,7}${NOT_PLACE}[A-Z][A-Za-z'-]+(?:\\s+[A-Z][A-Za-z'-]+){0,3}`),
  new RegExp(`\\b(?:[Ss]ervice [Aa]reas?|[Aa]reas? (?:[Ww]e )?[Ss]erved?)\\s*(?:[:\\u2013\\u2014-]|includes?|is|are|covers?)?\\s*(?:the\\s+)?${NOT_PLACE}[A-Z][A-Za-z'-]+(?:\\s+[A-Z][A-Za-z'-]+){0,3}`),
  /\bwithin\s+(?:about\s+)?\d{1,3}\s*(?:miles?|mi|km|kilomet(?:er|re)s)\s+of\b/i,
];
export function serviceAreaText(text: string): string | null {
  for (const re of AREA_RES) {
    const m = re.exec(text);
    if (m) return m[0];
  }
  return null;
}

const DAY = "(?:mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?|sun)(?:day)?s?|weekdays?|weekends?|daily|every day";
const TIME = "(?:\\d{1,2}(?::\\d{2})?\\s*[ap]\\.?m\\b|\\d{1,2}:\\d{2}|\\d{1,2}\\s*(?:-|\\u2013|to)\\s*\\d{1,2}\\b)";
const HOURS_RE = new RegExp(`\\b(?:${DAY})\\b[^.!?]{0,40}?\\b${TIME}|\\b${TIME}[^.!?]{0,25}?\\b(?:${DAY})\\b`, "i");
const ROUND_CLOCK_RE = /\b24\s*\/\s*7\b|\b(?:open )?24[\s-]hours?\b|\baround the clock\b/i;
/** Opening hours in words: a day with a time, or round-the-clock wording. */
export function hoursText(text: string): string | null {
  return (HOURS_RE.exec(text) ?? ROUND_CLOCK_RE.exec(text))?.[0] ?? null;
}

const EMERGENCY_RE = /\bemergency\s+(?:[\w&]+\s+){0,2}?(?:services?|repairs?|calls?|response|visits?|plumb\w+|electric\w+|hvac|heating|cooling|roof\w+|locksmiths?)\b/i;
const WHEN_RE = /\b24\s*\/\s*7\b|\b24[\s-]hours?\b|\baround the clock\b|\bafter[\s-]hours\b|\b(?:nights?|evenings?|weekends?|holidays?)\b|\bday or night\b|\bany ?time\b/i;
/** An emergency-service claim, and the words that say when it is available (null when the page does not say). */
export function emergencyClaim(text: string): { claim: string; when: string | null } | null {
  const claim = EMERGENCY_RE.exec(text)?.[0];
  return claim ? { claim, when: WHEN_RE.exec(text)?.[0] ?? null } : null;
}

/** Wording of a link or button that starts a service request ("Request service", "Get a free quote", "Book online"). */
export const REQUEST_TEXT = /\b(?:request|schedule|book|get|make)\b.{0,24}\b(?:service|repair|appointment|visit|estimate|quote)\b|\bfree (?:estimate|quote)s?\b|\b(?:book|schedule) (?:now|online)\b/i;

function tradeIn(html: string, localNodes: JsonLdNode[]): boolean {
  const $ = parse(html);
  const names = [$("title").first().text(), $("h1").first().text(), $('meta[property="og:site_name"]').attr("content") ?? "", ...localNodes.map((n) => (typeof n.name === "string" ? n.name : ""))];
  return names.some((s) => TRADE_RE.test(collapse(s))) && !names.some((s) => NOT_TRADE_RE.test(collapse(s)));
}

/** The home page declares a home-service trade: a trade type, or a generic local business whose name, title or heading names a trade. */
export function declaresTrade(homeHtml: string): boolean {
  if (nodesOfType(homeHtml, TRADE_TYPES).length > 0) return true;
  const local = nodesOfType(homeHtml, LOCAL_BUSINESS_TYPES);
  return local.length > 0 && tradeIn(homeHtml, local);
}

/**
 * No structured data to go by: the title, main heading or site name must name a trade AND at least two of three signs
 * must be on the page (a phone number, a stated service area, wording that starts a service request). One sign alone is
 * not enough: a blog, a supplier or a trade body can name a trade too, and a wrong "yes" would fail checks that do
 * not apply. When unsure the answer is no, and the service checks are N/A (D-221).
 */
export function readsAsTrade(homeHtml: string): boolean {
  if (!tradeIn(homeHtml, [])) return false;
  const text = spacedText(homeHtml);
  const signs = [telLinks(homeHtml).length > 0 || phoneInText(text) !== null, serviceAreaText(spacedText(homeHtml, { skipNav: true })) !== null, REQUEST_TEXT.test(text)];
  return signs.filter(Boolean).length >= 2;
}

/** N/A evidence of the service checks on every other site: says why, and that nothing was scored. */
export const SERVICE_NA_DETAIL = "scored only for local service businesses such as HVAC, plumbing or electrical; this site was not recognised as one, so this check does not count";
