import { REPORT_RETENTION_DAYS } from "@/server/limits"; // numbers only, no server code

/**
 * Display words shared by the report page and the PDF (design pass, D-48..D-63). Presentation only.
 */
export const SITE_TYPE_WORD: Record<string, string> = { ecommerce: "Ecommerce", event: "Events and ticketing", service: "Local service business", other: "Other" };

export const SITE_TYPE_SOURCE: Record<string, string> = {
  override: "set for this scan",
  "jsonld-raw": "detected from structured data",
  "jsonld-rendered": "detected from structured data",
  "page-kinds": "detected from the pages found",
  "service-wording": "our best guess from the wording on the home page",
  default: "nothing more specific detected",
};

export const FIX_SOURCE_TEXT = {
  llm: "Written by AI from this scan's evidence only",
  mixed: "AI-written where it passed validation, standard fixes for the rest",
  template: "Standard fixes for each failed or partial check",
} as const;

/**
 * The sentences a template fix adds after its own "why" (PRD-04 requirements 1 and 2). The templates themselves are
 * in src/lib/fixlist/templates.ts. Proposed wording; Shane edits.
 */
export const FIX_TEXT = {
  partlyPassing: "Partly passing: see the evidence in Every check.",
  passedOn: (passed: number, pages: number) => `Passed on ${passed} of ${pages} pages.`,
  notPassing: "Not passing:",
} as const;

/** "1 page request", "3 page requests": never "1 requests" or "request(s)" (PRD-04 requirement 4). */
export function countOf(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/**
 * Sentences of the report page and the PDF that PRD-04 added or changed (review 2026-11-20, UX-1, UX-8, UX-11,
 * A11Y-6). Proposed wording; Shane edits. Every one is listed, old and new, in the pull request.
 */
export const REPORT_TEXT = {
  /** The label of every toggle that holds technical detail. Works without JavaScript (details/summary). */
  details: "Details",
  scoreHeading: "Agent-readiness score",
  /** After the score heading, so the site is named in a heading (A11Y-6). */
  scoreFor: (host: string) => `for ${host}`,
  /** Requirement 3: shown only when the address entered was not the site's home page. */
  deepLink: (path: string, home: string) => `You entered ${path}. Crawlspace scores a site from its home page, so this report is for ${home}.`,
  /** PRD-07 requirement 6: in place of the deep-link note when the root answered 404/410 and a path was scored. */
  pathScope: (host: string, status: number, scope: string) => `The root of ${host} answered ${status}, so this report treats ${scope} as the site's home page.`,
  fixesHeading: "Fix these first",
  /** Requirement 6: at 100/100 the heading says so instead of "Fix these first". */
  noFixesHeading: "Nothing to fix",
  noFixesBody: "Every applicable check passed.",
  /** Requirement 8 (D-28 still holds: visible to the visitor), now a plain line under "How this site was read". */
  dropped: (n: number) =>
    n === 1
      ? "1 AI suggestion was dropped because it did not pass validation against this scan (for example, it cited a check or page that is not in it)."
      : `${n} AI suggestions were dropped because they did not pass validation against this scan (for example, they cited a check or page that is not in it).`,
  scoreSummary: (passed: number, applicable: number, partial: number, failed: number) =>
    `${passed} of ${applicable} ${applicable === 1 ? "check that applies" : "checks that apply"} passed, ${partial} passed in part and ${failed} failed.`,
  crawlSummary: (pages: number, scripts: number, blocked: number) =>
    `${countOf(pages, "page request", "page requests")} and ${countOf(scripts, "script request", "script requests")}, all GET, at most one per second, as CrawlspaceBot; ${countOf(blocked, "other browser request", "other browser requests")} blocked.`,
} as const;

/**
 * The path a visitor entered when the report is for another page, else null (PRD-04 requirement 3). The scan row keeps
 * the address as entered; the crawl always starts at the home page (D-120). No note for the home page itself, for a
 * query on the home page (tracking parameters), or when the entered address is the page the report is for (a home
 * page that redirects to /en-us/, entered as /en-us/).
 */
export function enteredDeepPath(enteredUrl: string | null | undefined, finalUrl?: string): string | null {
  if (!enteredUrl) return null;
  try {
    const u = new URL(enteredUrl);
    if (u.pathname === "/" || u.pathname === "") return null;
    if (finalUrl) {
      const f = new URL(finalUrl);
      if (f.origin === u.origin && f.pathname === u.pathname) return null;
    }
    return `${u.pathname}${u.search}`;
  } catch {
    return null;
  }
}

/**
 * A stopped scan in plain words (PRD-04 requirements 4, 5 and 10; review 2026-11-20, UX-4, UX-6). `title` is the
 * page heading, `plain` the sentence a marketer reads, `technical` the stored reason word for word (D-62), shown
 * behind "Details". A robots.txt stop is a finding about the site (tone "finding"); the rest are stops.
 */
export interface StopView {
  kind: "robots-all" | "robots-bot" | "robots-path" | "robots-error" | "robots-unreadable" | "home-status" | "unreachable" | "refused" | "failed" | "other";
  tone: "finding" | "stop";
  title: string;
  lead: string;
  plain: string;
  technical: string | null;
  /** Short status for the operator's table. */
  operator: string;
}

const STOPPED = "This scan stopped";
/** The stored reason exactly as written (D-62); only a closing full stop is added. */
const verbatim = (s: string) => (/[.!?]$/.test(s) ? s : `${s}.`);
const sentence = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) + (/[.!?]$/.test(s) ? "" : ".") : s);

export function stopView(error: string | null | undefined): StopView {
  const m = (error ?? "").trim();
  const reason = m.replace(/^refused:\s*/i, "");
  // Only the crawler's own robots.txt sentences count, not a host or path that merely contains the words
  const robots = /^robots\.txt(?: on \S+ \(the home page redirects there\))? (?:disallows |returned \d{3};|could not be read \()/.test(reason);
  if (robots) {
    const base = { tone: "finding" as const, lead: "Finding:", technical: verbatim(reason), operator: "Stopped: robots.txt" };
    const dis = /disallows CrawlspaceBot( by name)? from (\S+); not scanning$/.exec(reason);
    const who = dis?.[1] ? "CrawlspaceBot" : "crawlers it does not name";
    if (dis && dis[2] !== "/")
      return { ...base, kind: "robots-path", title: "This site's robots.txt blocks the page its address leads to", plain: `robots.txt does not let ${who} read ${dis[2]}, a page this address leads to, so we stopped. Other parts of the site may be open.` };
    // "by name": the file has a group that names CrawlspaceBot. Other crawlers may be in the same group, or blocked by
    // another one, so the sentence says only what was not checked.
    if (dis && dis[1])
      return { ...base, kind: "robots-bot", title: "This site's robots.txt blocks CrawlspaceBot", plain: "robots.txt has a rule that names CrawlspaceBot and tells it not to read the home page, so we stopped without reading any page. We did not check what the file tells other crawlers or AI agents." };
    if (dis)
      return { ...base, kind: "robots-all", title: "This site asks crawlers not to read it", plain: "robots.txt tells every crawler it does not name not to read the home page, so AI agents that obey it are turned away too unless the file lets them in by name. We stopped without reading any page." };
    const status = /returned (\d{3}); treating as disallow-all/.exec(reason);
    if (status)
      return { ...base, kind: "robots-error", title: "This site's robots.txt could not be loaded", plain: `The server answered with an error (HTTP ${status[1]}) when asked for robots.txt. Crawlers are expected to treat that as "do not read", so we stopped without reading any page. Try again later.` };
    return { ...base, kind: "robots-unreadable", title: "This site's robots.txt could not be read", plain: "We could not read robots.txt. Without it a crawler has to assume it is not welcome, so we stopped without reading any page. Try again later." };
  }
  const stop = { tone: "stop" as const, title: STOPPED, operator: "Failed" };
  if (/^refused:/i.test(m)) {
    const home = /^the home page \S+ answered HTTP (\d{3}); not scanning$/.exec(reason);
    if (home) return { ...stop, kind: "home-status", lead: "Not scanned.", plain: `The home page answered with an error (HTTP ${home[1]}), so there was nothing to score.`, technical: verbatim(reason) };
    if (/^could not fetch the home page/.test(reason)) return { ...stop, kind: "unreachable", lead: "Not scanned.", plain: "We could not reach the site's home page.", technical: verbatim(reason) };
    const hint = /private|loopback|link-local|reserved|refused at connect/i.test(reason)
      ? "We only scan public websites, so we didn't connect to it."
      : /scheme .* not allowed/i.test(reason)
        ? "Use an address that starts with http:// or https://."
        : /not a valid URL|could not resolve|has no addresses/i.test(reason)
          ? "Check the address; try one like yourstore.com."
          : /credentials/i.test(reason)
            ? "Leave out the user name and password."
            : "";
    return hint ? { ...stop, kind: "refused", lead: "Not scanned.", plain: hint, technical: verbatim(reason) } : { ...stop, kind: "refused", lead: "Not scanned.", plain: sentence(reason), technical: null };
  }
  if (/^scan failed:\s*/i.test(m)) return { ...stop, kind: "failed", lead: "The scan failed.", plain: sentence(m.replace(/^scan failed:\s*/i, "")), technical: null };
  return { ...stop, kind: "other", lead: "", plain: sentence(m || "the scan did not finish"), technical: null };
}

/** `Nov 18, 2026, 4:05 PM UTC`: fixed locale and zone, so server, browser and PDF render the same text. */
export function formatWhen(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }).format(d)} UTC`;
}

/**
 * The two end states of a scan page that are not errors (PRD-03 requirements 7 and 9). Short proposed wording;
 * Shane edits (PRD-04).
 */
export const SCAN_SCREEN_TEXT = {
  expired: {
    title: "This report has expired",
    body: `Reports are kept for ${REPORT_RETENTION_DAYS} days. Scan the site again to get a new one.`,
  },
  stale: {
    title: "This scan did not finish",
    body: "It stopped before a report was made, so there is nothing to show. Scan the site again.",
  },
} as const;

/** The saved example report (PRD-06 requirement 5; proposal, Shane edits). */
export const EXAMPLE_TEXT = {
  homeLink: "See an example report",
  homeHint: (host: string) => `· a saved scan of ${host}, no email needed`,
  eyebrow: "Example report",
  banner: (host: string, when: string) =>
    `This is a saved example, not a live scan: Crawlspace scanned ${host} on ${when}. It does not change when the site changes.`,
  headingLabel: "saved example",
  pagesSaved: (pages: number) => `${countOf(pages, "page", "pages")} saved`,
  crawlNote: (pages: number) =>
    `The saved scan kept ${countOf(pages, "page", "pages")}; it does not keep how many requests the scan made. The score comes from those pages with the same checks as every scan; the fixes are the standard ones, not written by AI.`,
  scanYours: "Scan your own site",
} as const;

/** The progress page without JavaScript (PRD-05 requirement 10; proposal, Shane edits). */
export const PROGRESS_TEXT = {
  noScriptRefresh: (seconds: number) => `This page checks for your report every ${seconds} seconds.`,
  checkAgain: "Check again",
} as const;

/**
 * Error codes for messages that travel in a URL after a no-JS form post (D-61). Pages show only these fixed
 * sentences, so nobody can put their own words on a branded page through a link.
 */
export const URL_ERRORS = {
  "pdf-email": "Enter a valid email address to download the PDF.",
  "pdf-busy": "Too many download requests for this report; try again later.",
  "pdf-limit": "Too many download requests; try again later.",
  "pdf-not-ready": "This scan has not finished, so there is no report to download yet.",
  "pdf-expired": "This report has expired; scan the site again.",
  "scan-empty": "Enter a website address.",
  "scan-long": "That address is too long.",
  "scan-refused": "We only scan public websites at http:// or https:// addresses, so we didn't connect to that one.",
  "scan-busy": "The scanner is busy; try again in a minute.",
  "scan-hourly": "The scanner has reached its hourly limit for new scans; try again later.",
  "scan-brand": "Enter a brand name of up to 100 characters, or leave it blank.",
  "scan-domains": "Enter up to 5 extra domains, like yourbrand.co.uk, separated by commas.",
  // PRD-09 (flag off by default): only a scan form with the questionnaire can produce it. DRAFT, Shane edits.
  "scan-ownership": "Answer every ownership question, or untick the box to scan without them.",
  failed: "Something went wrong; try again.",
} as const;
export type UrlErrorCode = keyof typeof URL_ERRORS;

export function urlErrorText(code: string | null | undefined): string | null {
  if (!code) return null;
  return (URL_ERRORS as Record<string, string>)[code] ?? URL_ERRORS.failed;
}

/** Code for a gate/scan failure (status from the service; message only used to tell refusals apart). */
/** What the PDF gate answers that it did not answer before PRD-03. Proposed wording; Shane edits (PRD-04). */
export const PDF_GATE_TEXT = {
  /** Per scan per hour (D-38): the sentence the gate already used. */
  scanLimit: "too many download requests for this report; try again later",
  /** Per client address or in total per hour: "for this report" would not be true. */
  limit: "too many download requests; try again later",
  expired: "this report has expired; scan the site again",
} as const;

/**
 * The consent checkbox on the PDF gate, shown only when HubSpot lead capture is on (PRD-03 requirement 5, D-132).
 * Proposed wording; Shane edits (PRD-04).
 */
export const PDF_CONSENT_LABEL = "Also add my email to Lab Intelligence's contact list in HubSpot. Optional: the PDF downloads either way.";
/**
 * The same box when the report has ownership answers (PRD-09; review MF-1): the tick then also sends the scores and the
 * answers, so the label says so. DRAFT, Shane edits.
 */
export const PDF_CONSENT_LABEL_OWNERSHIP =
  "Also add my email, with this report's scores and my ownership answers, to Lab Intelligence's contact list in HubSpot. Optional: the PDF downloads either way.";

export function pdfErrorCode(status: number, message?: string): UrlErrorCode {
  return status === 400 ? "pdf-email" : status === 429 ? (message === PDF_GATE_TEXT.limit ? "pdf-limit" : "pdf-busy") : status === 409 ? "pdf-not-ready" : status === 410 ? "pdf-expired" : "failed";
}

/**
 * What the scan service answers when it will not start a scan now (HTTP 429). One sentence covers both hourly limits
 * (per client address and in total), because without CRAWLSPACE_TRUSTED_PROXY_HOPS every visitor shares one bucket
 * and "you have started 5 scans" would be untrue for most of them. Proposed wording (PRD-03); Shane edits (PRD-04).
 */
export const SCAN_LIMIT_TEXT = {
  busy: "the scanner is busy; try again in a minute",
  hourly: "the scanner has reached its hourly limit for new scans; try again later",
} as const;

/**
 * Public failure categories (PRD-03 requirement 10; review 2026-11-20, SEC-9). A scan that fails for a reason the
 * crawler did not state itself is stored as `failed:<code>` and shown as one of these fixed sentences; the real error
 * text goes to the server log only. Short proposed wording; Shane edits (PRD-04 requirement 10).
 */
export const SCAN_FAILURE_TEXT = {
  timeout: "It took too long and was stopped",
  internal: "Something went wrong on our side",
} as const;
export type ScanFailureCode = keyof typeof SCAN_FAILURE_TEXT;

/** The causes a stated reason or a crawl note may name in public (review of PRD-03, D-136). Proposed wording; Shane edits (PRD-04). */
export const PUBLIC_CAUSES = {
  notFound: "the address could not be found",
  timeout: "no answer in time",
  refused: "the connection was refused",
  closed: "the connection was closed",
  tls: "the secure connection failed",
  redirects: "too many redirects",
  other: "an unexpected error",
} as const;

/** Sentences the SSRF guard and the crawler write themselves, whole; they are shown as written (D-62, D-123). */
const AUTHORED_CAUSES = [
  /^\S+ is a private, loopback, link-local or reserved address$/,
  /^\S+ resolves to \S+, a private, loopback, link-local or reserved address$/,
  /^refused at connect: \S+ resolves to \S+$/,
  /^scheme \S+ is not allowed \(http\/https only\)$/,
  /^URLs with credentials are not allowed$/,
  /^not a valid URL$/,
  /^\S+ has no addresses$/,
  /^redirect loop between robots\.txt files$/,
  /^page budget used up \([a-z /.-]{1,40}\)$/,
];

/**
 * The crawler's reasons and notes sometimes end in the message of whatever error was thrown (a network error, but
 * equally a bug's "Cannot read properties of undefined" or a path from the browser launcher). In public that tail is
 * replaced by one of a closed set of causes; the guard's own sentences pass through only when the tail is exactly
 * one of them. Applying it twice changes nothing.
 */
export function publicCause(raw: string): string {
  if ((Object.values(PUBLIC_CAUSES) as string[]).includes(raw)) return raw;
  if (raw.length <= 300 && AUTHORED_CAUSES.some((re) => re.test(raw))) return raw;
  const head = raw.slice(0, 2000);
  if (/ENOTFOUND|EAI_AGAIN|getaddrinfo|could not resolve/i.test(head)) return PUBLIC_CAUSES.notFound;
  if (/too many redirects/i.test(head)) return PUBLIC_CAUSES.redirects;
  if (/timeout|timed out|ETIMEDOUT|aborted/i.test(head)) return PUBLIC_CAUSES.timeout;
  if (/ECONNREFUSED/.test(head)) return PUBLIC_CAUSES.refused;
  if (/ECONNRESET|EPIPE|socket hang up|other side closed|premature close/i.test(head)) return PUBLIC_CAUSES.closed;
  if (/certificate|CERT_|\bSSL\b|\bTLS\b/i.test(head)) return PUBLIC_CAUSES.tls;
  return PUBLIC_CAUSES.other;
}

const UNREADABLE_OPEN = " could not be read (";
const UNREADABLE_CLOSE = "); treating as disallow-all and not scanning";

/**
 * One stated reason or crawl note, safe to show: the lead-in is kept, an embedded raw cause is replaced
 * (`publicCause`). The shapes are the crawler's own: "… could not be read (<cause>); …", "… could not resolve
 * <host>: <cause>" (anywhere in the text), "… failed: <cause>" and "… failed, using raw HTML: <cause>". Plain string
 * searches, so a long hostile text costs time in proportion to its length and no more.
 */
export function publicReason(text: string): string {
  const open = text.indexOf(UNREADABLE_OPEN);
  if (open >= 0 && text.endsWith(UNREADABLE_CLOSE)) {
    const from = open + UNREADABLE_OPEN.length;
    return `${text.slice(0, from)}${publicCause(text.slice(from, text.length - UNREADABLE_CLOSE.length))}${UNREADABLE_CLOSE}`;
  }
  const at = text.indexOf("could not resolve ");
  if (at >= 0) {
    const host = /^could not resolve [^:\s]{1,255}/.exec(text.slice(at, at + 300));
    if (host) return text.slice(0, at) + host[0];
  }
  for (const mark of [" failed, using raw HTML: ", " failed: "]) {
    const i = text.indexOf(mark);
    if (i >= 0) return `${text.slice(0, i + mark.length)}${publicCause(text.slice(i + mark.length))}`;
  }
  return text;
}

/**
 * What a stored scan error may say in public. Kept as written: the crawler's and the guard's own reasons
 * ("refused: …", D-62, D-123) and the restart notice ("interrupted: …"). Everything else, including raw exception
 * text stored by earlier versions, becomes a fixed category.
 */
export function publicScanError(stored: string | null): string | null {
  if (stored === null) return null;
  if (/^interrupted: /.test(stored)) return stored;
  if (/^refused: /.test(stored)) return `refused: ${publicReason(stored.slice("refused: ".length))}`;
  const code = /^failed:([a-z]+)$/.exec(stored)?.[1];
  const text = (SCAN_FAILURE_TEXT as Record<string, string>)[code ?? ""] ?? SCAN_FAILURE_TEXT.internal;
  return `scan failed: ${text}`;
}

export function scanErrorCode(status: number, message: string): UrlErrorCode {
  if (message === IMPOSTOR_FORM_TEXT.brandError) return "scan-brand";
  if (message === IMPOSTOR_FORM_TEXT.domainsError) return "scan-domains";
  if (message === OWNERSHIP_FORM_TEXT.incomplete) return "scan-ownership";
  if (status === 429) return message === SCAN_LIMIT_TEXT.hourly ? "scan-hourly" : "scan-busy";
  if (/^refused:/i.test(message)) return "scan-refused";
  if (/too long/i.test(message)) return "scan-long";
  if (/enter a website address/i.test(message)) return "scan-empty";
  return "failed";
}

/**
 * The impostor check's opt-in on the scan form (PRD-08, D-174 3a). Proposed wording; Shane edits before deploy.
 */
export const IMPOSTOR_FORM_TEXT = {
  optIn: "Also check what AI assistants cite for my brand",
  optInHint: (questions: number) =>
    `Optional. We ask AI assistants ${questions} questions customers ask about your brand, such as how to get a refund or log in, and list any cited site that is not on your list of domains.`,
  brandLabel: "Brand name (optional)",
  brandHint: "Leave blank to use the name on your home page.",
  domainsLabel: "Your other domains (optional, up to 5)",
  domainsHint: "Separate them with commas, like yourbrand.co.uk, yourbrand-shop.com. The domain you scan is always on the list.",
  brandError: "enter a brand name of up to 100 characters, or leave it blank",
  domainsError: "enter up to 5 extra domains, like yourbrand.co.uk, separated by commas",
} as const;

const listOf = (items: string[]) => (items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);

/**
 * The impostor check's section on the report page and in the PDF (PRD-08 requirements 6 to 8 and 11). No verdict
 * words about a named domain: a flagged host is "a site not on your list of domains, cited as a source for {brand}".
 * Proposed wording; Shane edits, and a legal read is advised before deploy (PRD-08 section 8).
 */
export const IMPOSTOR_TEXT = {
  heading: (brand: string) => `What AI assistants cite for ${brand}`,
  brandUsed: (brand: string, source: string) => `Brand name used: ${brand} (${IMPOSTOR_BRAND_SOURCE[source] ?? source}).`,
  ownedList: (domains: string[]) => `Your list of domains: ${domains.join(", ")}.`,
  notAvailable: "This check is not available right now: no AI assistant is connected to Crawlspace. The rest of this report is not affected.",
  limited: "This check was not run: it has reached its limit for this hour. Scan again later to run it. The rest of this report is not affected.",
  asked: (engines: string[], perEngine: number, when: string) =>
    `We asked ${listOf(engines)} ${countOf(perEngine, "question", "questions")}${engines.length > 1 ? " each" : ""} that customers ask, such as how to get a refund or log in, on ${when}.`,
  reused: {
    cache: "These answers were given to an earlier check of the same brand in the last 24 hours, so the assistants were not asked again.",
    rerun: "These are the answers stored with the original scan; the assistants were not asked again.",
  } as Record<string, string>,
  failed: (n: number) => `${countOf(n, "question", "questions")} got no answer.`,
  noneFlagged: "None of the sites they cited resembled your brand or your domains without being on your list.",
  /** Not a clean result: nothing came back to compare (review 2026-12-12, D-193). */
  noAnswers: "None of the questions got an answer, so there is nothing to compare with your list. This says nothing about your brand.",
  noCitations: "The answers cited no sites, so there is nothing to compare with your list.",
  flaggedCount: (n: number) =>
    n === 1
      ? "1 cited site is not on your list of domains and its address resembles your brand or one of your domains."
      : `${n} cited sites are not on your list of domains and their addresses resemble your brand or one of your domains.`,
  /** Requirement 6, word for word. */
  flaggedLabel: (brand: string) => `a site not on your list of domains, cited as a source for ${brand}`,
  firstHeading: "The first one",
  assistant: "Assistant",
  question: "Question",
  askedAt: "Asked",
  cited: "Cited URL",
  clip: "From the answer",
  whyFlagged: "Why it is listed",
  rule: {
    "contains-brand": "its domain contains your brand name or one of your domain names",
    "other-suffix": "it is one of your domain names under another ending",
    "edit-distance": "its domain is one or two letters away from one of your domain names",
    hyphen: "it is one of your domain names with a hyphen added or removed",
    "free-hosting-path": "it is a page on a free hosting site whose address names your brand",
  } as Record<string, string>,
  caveat:
    "We did not visit these sites or check who owns them. Some may be yours, a partner's or a reseller's. Answers change from run to run, and an assistant's API may answer differently from its app, so this is one sample.",
  todoHeading: "What to do",
  todo: [
    "Check each address letter by letter. If it is yours, add it to your list of domains next time you scan.",
    "If it is not yours, ask your registrar, or the registrar of that domain, for an abuse review.",
    "Consider registering the obvious look-alikes of your own domain.",
    "Publish your official addresses for login, refunds and support on your own site, and list them in llms.txt and in your Organization structured data (sameAs). Crawlspace checks that llms.txt and Organization data are present, not which addresses they list.",
  ],
  todoLimit: "These steps make your own addresses easier to find. They do not guarantee that AI assistants stop citing other sites.",
  pdfPointer: "Every listed site and the full log of questions and answers are in the PDF.",
  pdfFlaggedHeading: "Sites not on your list of domains",
  pdfLogHeading: "Every question asked",
  sources: "Sources",
  pdfNoCitations: "no sources cited",
  verdict: { owned: "on your list", "look-alike": "not on your list; resembles your brand or domains", other: "other site" } as Record<string, string>,
} as const;

/**
 * The bold outcome sentence of a finished check. "None of the sites they cited…" only when sites were cited: a run
 * with no answers, or answers without sources, is not a clean result (review 2026-12-12, D-193).
 */
export function impostorOutcome(f: { answered: number; counts: Record<string, number>; flaggedCount: number }): string {
  if (f.flaggedCount > 0) return IMPOSTOR_TEXT.flaggedCount(f.flaggedCount);
  if (f.answered === 0) return IMPOSTOR_TEXT.noAnswers;
  if (Object.values(f.counts).reduce((a, b) => a + b, 0) === 0) return IMPOSTOR_TEXT.noCitations;
  return IMPOSTOR_TEXT.noneFlagged;
}

export const IMPOSTOR_BRAND_SOURCE: Record<string, string> = {
  visitor: "as you entered it",
  jsonld: "from your Organization structured data",
  og: "from your og:site_name tag",
  title: "from your home page title",
  domain: "from your domain name",
};

/**
 * The ownership questionnaire's opt-in on the scan form (PRD-09 section 4). Shown only when
 * CRAWLSPACE_OWNERSHIP_ENABLED=1 (off by default). DRAFT wording, Shane edits before turning the flag on. The questions
 * and their answers are in src/lib/ownership/questionnaire.ts.
 */
export const OWNERSHIP_FORM_TEXT = {
  optIn: "Also answer 10 questions about who owns agent readiness on your team",
  optInHint:
    "Optional. If you tick it, the questions appear below; answer all ten. Your report then adds an ownership score and, when the scan has a score, a combined band. Your answers are kept with this report, and anyone with the report's link can download them in the PDF. They go to Lab Intelligence's HubSpot only if you also tick that box when you download the PDF.",
  legend: "Who owns agent readiness",
  /** The second submit button, after question 10 (D-229). Not "Scan my site": two buttons with one name confuse a screen reader's list. DRAFT. */
  submit: "Scan with my answers",
  incomplete: "answer every ownership question, or untick the box to scan without them",
  /** Shown before anything is sent when the browser runs JavaScript: which questions have no answer (review MF-4). */
  missing: (nums: number[]) => `answer ownership question${nums.length === 1 ? "" : "s"} ${nums.length === 1 ? nums[0] : `${nums.slice(0, -1).join(", ")} and ${nums[nums.length - 1]}`}, or untick the box to scan without them`,
} as const;

/**
 * The combined band on the report page and in the PDF (PRD-09 section 7). Shown only when the questionnaire was
 * answered and the flag is on. DRAFT wording, Shane edits. Promises only what the app does: the PDF really holds every
 * answer and a next step for each (src/lib/report/pdf.ts, drawOwnership).
 */
export const OWNERSHIP_TEXT = {
  heading: "Agent-readiness diagnostic",
  intro: (own: number, tech: number) =>
    `Two halves in one band: your answers about who owns agent readiness count ${own}%, and this site's agent-readiness score counts ${tech}%.`,
  bandLabel: "Combined band",
  band: { strong: "Strong", developing: "Developing", early: "Early", "not-started": "Not started" } as Record<string, string>,
  combinedLine: (score: string) => `Combined ${score} / 100`,
  ownershipLabel: "Ownership (your answers)",
  technicalLabel: "Agent-readiness score (this scan)",
  weightOf: (pct: number) => `counts ${pct}%`,
  noTechnical: "No check applied to this site, so there is no agent-readiness score to combine and no combined band. Your ownership score is shown on its own.",
  caveat:
    "The band sums up your own answers and this one scan. It is not a benchmark against other companies, and nobody checked the answers.",
  scoreUnchanged: "The agent-readiness score above does not change with your answers.",
  pdfPointer: "The PDF lists each of your answers by area, with the answer one step up the list for each.",
  // PDF only
  pdfHeading: "Who owns agent readiness",
  pdfPillars: "By area",
  pdfAnswer: "Your answer:",
  pdfNext: "One step up the list:",
  pdfTop: "This is the highest answer on the list.",
  gateExtra: "It also lists each of your ownership answers, with the answer one step up the list.",
} as const;
