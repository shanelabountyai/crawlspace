import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { brandFromSnapshot, loadPanel, normaliseBrand, parseExtraDomains, parseOwnedDomain, questionFor, titleBrand } from "@/lib/impostor";
import { IMPOSTOR_FORM_TEXT, scanErrorCode, URL_ERRORS } from "@/lib/report/words";
import type { Snapshot } from "@/lib/snapshot";
import { enginesFromEnv, parsePerplexityResponse } from "@/server/answer-engines";
import { impostorRequestFrom } from "@/server/impostor-service";
import { IMPOSTOR_PROMPTS_PER_ENGINE } from "@/server/limits";

const home = (html: string, url = "https://brindlewood.test/"): Snapshot => ({
  url,
  fetchedAt: "2026-12-12T10:00:00Z",
  siteTypeOverride: null,
  robots: null,
  sitemap: null,
  llms: null,
  rendered: true,
  scope: "/",
  pages: [{ id: "home", url, kind: "home", status: 200, ttfbMs: 1, rawHtml: html, renderedHtml: html }],
});

describe("prompt panel (requirement 3, D-175)", () => {
  const panel = loadPanel();
  it("is dated and has exactly the 8 prompts per engine Shane chose", () => {
    expect(panel.version).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(panel.prompts).toHaveLength(IMPOSTOR_PROMPTS_PER_ENGINE);
    expect(IMPOSTOR_PROMPTS_PER_ENGINE).toBe(8);
  });
  it("is weighted to refund/cancel and login/account, then support, official website and where to buy", () => {
    const n = (i: string) => panel.prompts.filter((p) => p.intent === i).length;
    expect(n("refund-cancel")).toBeGreaterThanOrEqual(n("login-account"));
    expect(n("login-account")).toBeGreaterThan(n("support-contact"));
    for (const i of ["support-contact", "official-website", "buy-pricing"]) expect(n(i), i).toBeGreaterThanOrEqual(1);
  });
  it("each prompt names only the brand", () => {
    for (const p of panel.prompts) {
      expect(p.text).toContain("{brand}");
      expect(p.text.replace("{brand}", "")).not.toMatch(/\{|\}|https?:|\.com|my site|our/i);
      expect(questionFor(p, "Brindlewood")).toContain("Brindlewood");
    }
  });
  it("refuses a panel file with a prompt that does not name the brand or repeats an id", () => {
    const raw = JSON.parse(readFileSync(join(process.cwd(), "rules/impostor-prompts.json"), "utf8"));
    expect(() => loadPanel({ ...raw, prompts: [{ id: "x", intent: "login-account", text: "Where do I log in?" }] })).toThrow();
    expect(() => loadPanel({ ...raw, prompts: [raw.prompts[0], raw.prompts[0]] })).toThrow(/duplicate/);
  });
});

describe("brand name (requirement 2)", () => {
  it("Organization JSON-LD name first", () => {
    const html = readFileSync(join(process.cwd(), "fixtures/impostor/brindlewood-site/index.html"), "utf8");
    expect(brandFromSnapshot(home(html))).toEqual({ brand: "Brindlewood", source: "jsonld" });
  });
  it("then og:site_name, then the title up to its first separator, then the domain", () => {
    expect(brandFromSnapshot(home('<head><meta property="og:site_name" content="Brindle  Home"><title>X | Y</title></head>'))).toEqual({ brand: "Brindle Home", source: "og" });
    expect(brandFromSnapshot(home("<head><title>Brindlewood | Home goods</title></head>"))).toEqual({ brand: "Brindlewood", source: "title" });
    expect(brandFromSnapshot(home("<head><title>Brindlewood - Home goods</title></head>"))).toEqual({ brand: "Brindlewood", source: "title" });
    expect(brandFromSnapshot(home("<p>no names</p>", "https://shop.brindlewood.co.uk/"))).toEqual({ brand: "brindlewood", source: "domain" });
    expect(titleBrand("Brindlewood · Shop")).toBe("Brindlewood");
  });
  it("the visitor's correction is normalised and bounded", () => {
    expect(normaliseBrand("  Brindle   wood ")).toBe("Brindle wood");
    expect(normaliseBrand("x".repeat(101))).toBeNull();
    expect(normaliseBrand("--")).toBeNull();
    expect(normaliseBrand(42)).toBeNull();
  });
});

describe("owned domains (requirement 1)", () => {
  it("parses up to 5 extra domains to their registrable domains", () => {
    expect(parseOwnedDomain("https://shop.brindlewood.co.uk/x")).toBe("brindlewood.co.uk");
    expect(parseExtraDomains("brindlewood.de, www.brindlewood.fr\nbrindlewood.de")).toEqual({ ok: true, domains: ["brindlewood.de", "brindlewood.fr"] });
    expect(parseExtraDomains("")).toEqual({ ok: true, domains: [] });
    expect(parseExtraDomains("a.test b.test c.test d.test e.test").ok).toBe(true);
    expect(parseExtraDomains("a.test b.test c.test d.test e.test f.test").ok).toBe(false);
    expect(parseExtraDomains("not_a domain!").ok).toBe(false);
    expect(parseExtraDomains("127.0.0.1").ok).toBe(false);
  });
});

describe("the form's impostor fields (D-174 3a)", () => {
  it("unticked: nothing is asked for, whatever the other fields hold", () => {
    expect(impostorRequestFrom({})).toEqual({ ok: true });
    expect(impostorRequestFrom({ impostor: "no", brand: "x".repeat(500), domains: "!!!" })).toEqual({ ok: true });
    expect(impostorRequestFrom({ impostor: "true" })).toEqual({ ok: true }); // only JSON true or the form value "yes"
  });
  it("ticked: brand and domains are read; bad ones are refused with fixed sentences that map to URL codes", () => {
    expect(impostorRequestFrom({ impostor: true })).toEqual({ ok: true, request: { brand: null, extraDomains: [] } });
    expect(impostorRequestFrom({ impostor: "yes", brand: " Brindlewood ", domains: "brindlewood.de" })).toEqual({ ok: true, request: { brand: "Brindlewood", extraDomains: ["brindlewood.de"] } });
    const b = impostorRequestFrom({ impostor: "yes", brand: "x".repeat(101) });
    expect(b).toEqual({ ok: false, error: IMPOSTOR_FORM_TEXT.brandError });
    const d = impostorRequestFrom({ impostor: "yes", domains: "a.test b.test c.test d.test e.test f.test" });
    expect(d).toEqual({ ok: false, error: IMPOSTOR_FORM_TEXT.domainsError });
    expect(URL_ERRORS[scanErrorCode(400, IMPOSTOR_FORM_TEXT.brandError)]).toBe(URL_ERRORS["scan-brand"]);
    expect(URL_ERRORS[scanErrorCode(400, IMPOSTOR_FORM_TEXT.domainsError)]).toBe(URL_ERRORS["scan-domains"]);
  });
});

describe("live engines (D-174, D-179): written, env-gated, never called here", () => {
  it("no key → no engine (the check is not available)", () => {
    expect(enginesFromEnv({} as NodeJS.ProcessEnv)).toEqual([]);
    expect(enginesFromEnv({ PERPLEXITY_API_KEY: "  " } as unknown as NodeJS.ProcessEnv)).toEqual([]);
  });
  it("a key → the Perplexity engine, built without any network call", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const engines = enginesFromEnv({ PERPLEXITY_API_KEY: "test-key-not-real" } as unknown as NodeJS.ProcessEnv);
    expect(engines.map((e) => e.id)).toEqual(["perplexity"]);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
  it("reads the answer and sources from the Agent API shape in Perplexity's migration guide (hand-written body)", () => {
    const body = {
      output: [
        { type: "search_results", results: [{ id: 1, url: "https://help.brindlewood.test/refunds" }, { id: 2, url: "https://news.example/x" }] },
        { type: "message", content: [{ type: "output_text", text: "Start a refund on the help site [1]." }] },
      ],
    };
    expect(parsePerplexityResponse(body)).toEqual({ text: "Start a refund on the help site [1].", citations: ["https://help.brindlewood.test/refunds", "https://news.example/x"] });
    expect(() => parsePerplexityResponse({})).toThrow();
    expect(() => parsePerplexityResponse({ output: [] })).toThrow();
  });
});
