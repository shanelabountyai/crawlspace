import { REPORT_RETENTION_DAYS } from "@/server/limits"; // numbers only, no server code

/**
 * Display words shared by the report page and the PDF (design pass, D-48..D-63). Presentation only.
 */
export const SITE_TYPE_WORD: Record<string, string> = { ecommerce: "Ecommerce", event: "Events and ticketing", other: "Other" };

export const SITE_TYPE_SOURCE: Record<string, string> = {
  override: "set for this scan",
  "jsonld-raw": "detected from structured data",
  "jsonld-rendered": "detected from structured data",
  "page-kinds": "detected from the pages found",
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
  if (status === 429) return message === SCAN_LIMIT_TEXT.hourly ? "scan-hourly" : "scan-busy";
  if (/^refused:/i.test(message)) return "scan-refused";
  if (/too long/i.test(message)) return "scan-long";
  if (/enter a website address/i.test(message)) return "scan-empty";
  return "failed";
}
