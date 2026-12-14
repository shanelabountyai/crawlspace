import { getDomain, getDomainWithoutSuffix } from "tldts";

/**
 * Registrable domains from the public suffix list (PRD-08 requirement 5; the `tldts` dependency, D-178). Private
 * suffixes count (netlify.app, github.io): `shop.netlify.app` is its own registrable domain, so owning it never owns
 * every other site on netlify.app, and `brand-login.netlify.app` can be compared with the brand.
 */
const OPTS = { allowPrivateDomains: true } as const;

/** Most extra owned domains a visitor may add (requirement 1). */
export const MAX_EXTRA_OWNED_DOMAINS = 5;

/** The host of an http(s) URL (or bare host) in lower case without trailing dots, or null. Other schemes have no host here. */
export function hostOf(input: string): string | null {
  const s = input.trim();
  if (!s) return null;
  for (const candidate of /^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? [s] : [`https://${s}`]) {
    try {
      const u = new URL(candidate);
      if (u.protocol !== "http:" && u.protocol !== "https:") return null;
      const h = u.hostname.toLowerCase().replace(/\.+$/, "");
      return h || null;
    } catch {
      return null;
    }
  }
  return null;
}

/** `help.brand.co.uk` → `brand.co.uk`; null for an IP address, `localhost` or anything without a registrable part. */
export function registrableDomain(host: string): string | null {
  if (/^\d+(\.\d+){3}$/.test(host) || host.includes(":") || host.startsWith("[")) return null;
  return getDomain(host, OPTS) || null;
}

/** `brand.co.uk` → `brand` (the label before the public suffix). */
export function labelOf(domain: string): string {
  return getDomainWithoutSuffix(domain, OPTS) || domain;
}

/** Lower case letters and digits only: "Brindle Wood" and "brindle-wood" both become "brindlewood". */
export function compact(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** A domain the visitor typed (`brand.de`, `https://shop.brand.com/x`) as its registrable domain, or null. */
export function parseOwnedDomain(input: string): string | null {
  const host = hostOf(input);
  if (!host || !/^[a-z0-9.-]+$/.test(host)) return null;
  return registrableDomain(host);
}

export type ExtraDomainsResult = { ok: true; domains: string[] } | { ok: false; error: string };

/**
 * The visitor's extra owned domains, separated by commas, spaces or new lines: at most MAX_EXTRA_OWNED_DOMAINS,
 * each a domain. Duplicates are dropped. Empty input is no extras.
 */
export function parseExtraDomains(input: unknown): ExtraDomainsResult {
  if (input === undefined || input === null) return { ok: true, domains: [] };
  if (typeof input !== "string") return { ok: false, error: "the extra domains could not be read" };
  if (input.length > 1000) return { ok: false, error: "the list of extra domains is too long" };
  const parts = input.split(/[\s,;]+/).filter(Boolean);
  const out: string[] = [];
  for (const p of parts) {
    const d = parseOwnedDomain(p);
    if (!d) return { ok: false, error: `"${p.slice(0, 60)}" is not a domain; enter domains like yourbrand.co.uk` };
    if (!out.includes(d)) out.push(d);
  }
  if (out.length > MAX_EXTRA_OWNED_DOMAINS) return { ok: false, error: `enter at most ${MAX_EXTRA_OWNED_DOMAINS} extra domains` };
  return { ok: true, domains: out };
}

/** Levenshtein distance, stopping early once it is above `max` (then returns max + 1). */
export function editDistance(a: string, b: string, max = Infinity): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
      cur.push(v);
      rowMin = Math.min(rowMin, v);
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length]!;
}
