import { EVIDENCE_DETAIL_MAX_CHARS } from "@/server/limits"; // numbers only, no server code
import { compact, editDistance, hostOf, labelOf, registrableDomain } from "./domains";
import { loadPanel } from "./panel";
import type { CitationEvidence, Classification, FlaggedHost, ImpostorFindings, ImpostorRecord, LookalikeRule, Verdict } from "./types";

/**
 * Guards against flagging ordinary sites (D-180). A brand token or owned label shorter than this is not looked for
 * inside other hosts ("Go" would match half the web). Edit distance 1 is used only for owned labels of at least
 * EDIT1_MIN_LABEL letters and distance 2 only from EDIT2_MIN_LABEL, so "acme" does not flag "acne".
 */
export const MIN_TOKEN = 4;
export const EDIT1_MIN_LABEL = 5;
export const EDIT2_MIN_LABEL = 8;

export interface ClassifyContext {
  ownedDomains: readonly string[];
  brand: string;
  freeHostingHosts: readonly string[];
}

/**
 * PRD-08 requirement 5, a pure function. Each cited URL is
 * - owned: its host is an owned domain or a subdomain of one;
 * - look-alike: not owned, and its registrable domain is an owned label under another suffix, the same label with a
 *   hyphen added or removed, contains the brand or an owned label, or is 1-2 edits from an owned label; or it is on a
 *   free-hosting host and its path names the brand or an owned label;
 * - other: everything else (news, reviews, marketplaces), not flagged.
 * Only the registrable domain is compared, never deeper subdomains or paths of ordinary sites, so a review site's
 * page about the brand stays "other" (D-180).
 */
export function classifyUrl(url: string, ctx: ClassifyContext): Classification {
  const host = hostOf(url);
  if (!host) return { url, host: "", verdict: "other" };
  const owned = ctx.ownedDomains.map((d) => d.toLowerCase());
  if (owned.some((d) => host === d || host.endsWith(`.${d}`))) return { url, host, verdict: "owned" };
  const reg = registrableDomain(host);
  if (!reg) return { url, host, verdict: "other" };
  const look = (rule: LookalikeRule): Classification => ({ url, host, verdict: "look-alike", rule });

  const label = labelOf(reg);
  const flat = compact(label);
  const ownedLabels = owned.map(labelOf);
  const tokens = [...new Set([...ownedLabels.map(compact), compact(ctx.brand)])].filter((t) => t.length >= MIN_TOKEN);

  if (ownedLabels.includes(label)) return look("other-suffix");
  if (ownedLabels.some((l) => compact(l) === flat && compact(l).length >= MIN_TOKEN)) return look("hyphen");
  if (tokens.some((t) => flat.includes(t))) return look("contains-brand");
  for (const l of ownedLabels.map(compact)) {
    if (l.length < EDIT1_MIN_LABEL) continue;
    const d = editDistance(flat, l, 2);
    if (d === 1 || (d === 2 && l.length >= EDIT2_MIN_LABEL)) return look("edit-distance");
  }
  if (ctx.freeHostingHosts.includes(host.replace(/^www\./, ""))) {
    let path = "";
    try {
      const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(url) ? url : `https://${url}`);
      path = compact(decodeURIComponent(`${u.pathname}${u.search}`));
    } catch {
      path = "";
    }
    if (tokens.some((t) => path.includes(t))) return look("free-hosting-path");
  }
  return { url, host, verdict: "other" };
}

/**
 * The answer around the citation, at most `max` characters (requirement 7, the evidence clip of D-127). Centred on
 * the cited URL, else its host, else the start of the answer. A cut end is marked "…".
 */
export function clipAround(text: string, url: string, host: string, max = EVIDENCE_DETAIL_MAX_CHARS): string {
  if (text.length <= max) return text;
  let at = text.indexOf(url);
  let len = url.length;
  if (at < 0 && host) {
    at = text.toLowerCase().indexOf(host);
    len = host.length;
  }
  if (at < 0) return `${text.slice(0, max - 1)}…`;
  const room = max - 2; // for the two "…"
  let start = Math.max(0, at - Math.floor((room - len) / 2));
  const end = Math.min(text.length, start + room);
  start = Math.max(0, end - room);
  return `${start > 0 ? "…" : ""}${text.slice(start, end)}${end < text.length ? "…" : ""}`;
}

/** A cited page as host and path, without its query. */
function pageOf(url: string, host: string): string {
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(url) ? url : `https://${url}`);
    return `${host}${u.pathname.replace(/\/+$/, "")}`.slice(0, 200);
  } catch {
    return host;
  }
}


/**
 * Classify every stored answer (requirement 9: computed on read, so a stored scan and an operator rerun of it read
 * the same way, and no engine is asked). Hosts are counted once each; flagged hosts are listed in the order first
 * cited, with every time they were cited. A page on a shared hosting site that is listed for its path is counted and
 * named as that page (host and path), not as the hosting site, which is someone else's (review 2026-12-12, D-192).
 */
export function classifyRecord(record: ImpostorRecord, freeHostingHosts: readonly string[] = loadPanel().freeHostingHosts): ImpostorFindings {
  const ctx: ClassifyContext = { ownedDomains: record.ownedDomains, brand: record.brand, freeHostingHosts };
  const seen = new Map<string, Verdict>();
  const flagged = new Map<string, FlaggedHost>();
  for (const a of record.answers) {
    for (const url of [...new Set(a.citations)]) {
      const c = classifyUrl(url, ctx);
      const key = c.rule === "free-hosting-path" ? pageOf(url, c.host) : c.host || url;
      if (!seen.has(key)) seen.set(key, c.verdict);
      if (c.verdict !== "look-alike") continue;
      const ev: CitationEvidence = { engine: a.engine, question: a.question, askedAt: a.askedAt, url, clip: clipAround(a.text, url, c.host) };
      const f = flagged.get(key);
      if (f) f.evidence.push(ev);
      else flagged.set(key, { host: key, rule: c.rule!, evidence: [ev] });
    }
  }
  const counts: Record<Verdict, number> = { owned: 0, "look-alike": 0, other: 0 };
  for (const v of seen.values()) counts[v]++;
  const failed = record.answers.filter((a) => a.error).length;
  return {
    status: record.status,
    brand: record.brand,
    brandSource: record.brandSource,
    ownedDomains: record.ownedDomains,
    panelVersion: record.panelVersion,
    ranAt: record.ranAt,
    engines: [...new Set(record.answers.map((a) => a.engine))],
    questions: record.answers.length,
    answered: record.answers.length - failed,
    failed,
    counts,
    flagged: [...flagged.values()],
    ...(record.reusedFrom ? { reusedFrom: record.reusedFrom } : {}),
  };
}
