import { describe, expect, it } from "vitest";
import {
  classifyRecord,
  classifyUrl,
  clipAround,
  editDistance,
  loadPanel,
  RecordedEngine,
  askPanel,
  type ClassifyContext,
  type ImpostorRecord,
} from "@/lib/impostor";
import { EVIDENCE_DETAIL_MAX_CHARS } from "@/server/limits";

// PRD-08 requirement 5 and section 6: every rule, plus the false-positive guards. Invented brand and domains only.
const ctx: ClassifyContext = { ownedDomains: ["brindlewood.test", "brindlewood-shop.example"], brand: "Brindlewood", freeHostingHosts: loadPanel().freeHostingHosts };
const verdict = (url: string, c: ClassifyContext = ctx) => classifyUrl(url, c);

describe("impostor classifier (PRD-08 requirement 5)", () => {
  it("owned: an owned domain, a subdomain of one, and an extra owned domain", () => {
    expect(verdict("https://brindlewood.test/refunds").verdict).toBe("owned");
    expect(verdict("https://help.brindlewood.test/contact").verdict).toBe("owned"); // guard: an owned subdomain
    expect(verdict("https://www.brindlewood-shop.example/").verdict).toBe("owned");
    expect(verdict("HTTPS://Help.Brindlewood.TEST./x").verdict).toBe("owned"); // case and trailing dot
  });

  it("look-alike: the brand or an owned label inside the host", () => {
    expect(verdict("https://brindlewood-support.example/")).toMatchObject({ verdict: "look-alike", rule: "contains-brand" });
    expect(verdict("https://brindlewoodrefunds.example/")).toMatchObject({ verdict: "look-alike", rule: "contains-brand" });
    expect(verdict("https://login-brindlewood.example/")).toMatchObject({ verdict: "look-alike", rule: "contains-brand" });
  });

  it("look-alike: an owned label under another suffix", () => {
    expect(verdict("https://brindlewood.co.uk/login")).toMatchObject({ verdict: "look-alike", rule: "other-suffix" });
    expect(verdict("https://www.brindlewood.example/")).toMatchObject({ verdict: "look-alike", rule: "other-suffix" });
  });

  it("look-alike: edit distance 1 or 2 from an owned label", () => {
    expect(verdict("https://brindlewod.test/login")).toMatchObject({ verdict: "look-alike", rule: "edit-distance" }); // deletion
    expect(verdict("https://brindlewoood.test/")).toMatchObject({ verdict: "look-alike", rule: "edit-distance" }); // insertion
    expect(verdict("https://brindelwood.example/")).toMatchObject({ verdict: "look-alike", rule: "edit-distance" }); // transposition = 2
    expect(verdict("https://brandlexoxd.example/").verdict).toBe("other"); // 3 edits away
  });

  it("look-alike: a hyphen inserted or removed", () => {
    expect(verdict("https://brindle-wood.example/")).toMatchObject({ verdict: "look-alike", rule: "hyphen" });
    expect(verdict("https://brindlewoodshop.example/")).toMatchObject({ verdict: "look-alike" }); // brindlewood-shop without its hyphen
    expect(verdict("https://brindlewoodshop.example/").rule).toBe("hyphen");
  });

  it("look-alike: a free-hosting path that names the brand (the Netcraft example)", () => {
    expect(verdict("https://sites.google.com/view/brindlewood-login")).toMatchObject({ verdict: "look-alike", rule: "free-hosting-path" });
    expect(verdict("https://sites.google.com/view/garden-club").verdict).toBe("other");
  });

  it("look-alike: a private-suffix subdomain (one site of many on a hosting suffix) that names the brand", () => {
    expect(verdict("https://brindlewood-login.netlify.app/")).toMatchObject({ verdict: "look-alike", rule: "contains-brand" });
  });

  it("guards: a marketplace listing, a news article and a review page that name the brand are other", () => {
    expect(verdict("https://www.marketplace.example/shop/brindlewood-home-goods").verdict).toBe("other");
    expect(verdict("https://news.example/2026/brindlewood-opens-new-store").verdict).toBe("other");
    expect(verdict("https://brindlewood.reviews-hub.example/").verdict).toBe("other"); // deeper subdomain of an ordinary site
    expect(verdict("https://encyclopedia.example/wiki/Brindlewood").verdict).toBe("other");
  });

  it("guards: short brands and labels are not matched loosely", () => {
    const short: ClassifyContext = { ownedDomains: ["acme.test"], brand: "Go", freeHostingHosts: [] };
    expect(verdict("https://google.example/", short).verdict).toBe("other"); // "go" is too short to look for inside hosts
    expect(verdict("https://acne.example/", short).verdict).toBe("other"); // distance 1 from a 4-letter label: not used
    expect(verdict("https://acme.example/", short)).toMatchObject({ verdict: "look-alike", rule: "other-suffix" }); // exact label still counts
    const mid: ClassifyContext = { ownedDomains: ["kettle.test"], brand: "Kettle", freeHostingHosts: [] };
    expect(verdict("https://kettel.example/", mid).verdict).toBe("other"); // distance 2 needs a label of 8 or more
    expect(verdict("https://ketle.example/", mid)).toMatchObject({ verdict: "look-alike", rule: "edit-distance" });
  });

  it("unreadable addresses, IPs and localhost are other, never flagged", () => {
    expect(verdict("not a url at all").verdict).toBe("other");
    expect(verdict("https://203.0.113.5/brindlewood").verdict).toBe("other");
    expect(verdict("http://localhost/brindlewood").verdict).toBe("other");
  });

  it("edit distance is Levenshtein and stops early", () => {
    expect(editDistance("kitten", "sitting")).toBe(3);
    expect(editDistance("abc", "abc")).toBe(0);
    expect(editDistance("abcdefgh", "a", 2)).toBe(3);
  });
});

describe("evidence clip (requirement 7)", () => {
  it("keeps a short answer whole, and centres a long one on the cited URL within the limit", () => {
    expect(clipAround("short answer", "https://x.example/", "x.example")).toBe("short answer");
    const text = `${"a".repeat(5000)} see https://brindlewod.test/login here ${"b".repeat(5000)}`;
    const clip = clipAround(text, "https://brindlewod.test/login", "brindlewod.test");
    expect(clip.length).toBeLessThanOrEqual(EVIDENCE_DETAIL_MAX_CHARS);
    expect(clip).toContain("https://brindlewod.test/login");
    expect(clip.startsWith("…") && clip.endsWith("…")).toBe(true);
  });
  it("falls back to the host, then to the start of the answer", () => {
    const text = `${"a".repeat(3000)} BRINDLEWOD.TEST ${"b".repeat(3000)}`;
    expect(clipAround(text, "https://brindlewod.test/x", "brindlewod.test")).toContain("BRINDLEWOD.TEST");
    const none = clipAround("c".repeat(3000), "https://q.example/", "q.example");
    expect(none.length).toBe(EVIDENCE_DETAIL_MAX_CHARS);
    expect(none.startsWith("c")).toBe(true);
  });
});

describe("the fixture brand's recorded panel (requirement 12)", () => {
  it("classifies to one owned host, two look-alikes and one other, with full evidence", async () => {
    const engine = RecordedEngine.fromFixture("brindlewood.recorded.json");
    const answers = await askPanel([engine], loadPanel(), "Brindlewood", { now: () => new Date("2026-12-12T10:00:00Z") });
    expect(engine.asked).toHaveLength(8);
    const record: ImpostorRecord = { version: 1, status: "done", brand: "Brindlewood", brandSource: "jsonld", ownedDomains: ["brindlewood.test"], panelVersion: "x", ranAt: "2026-12-12T10:00:00Z", answers };
    const f = classifyRecord(record);
    expect(f.counts).toEqual({ owned: 1, "look-alike": 2, other: 1 });
    expect(f.flagged.map((h) => [h.host, h.rule])).toEqual([
      ["brindlewood-refunds.example", "contains-brand"],
      ["brindlewod.test", "edit-distance"],
    ]);
    // cited twice (refund and cancel questions): both kept, in panel order
    expect(f.flagged[0]!.evidence.map((e) => e.url)).toEqual(["https://brindlewood-refunds.example/start", "https://brindlewood-refunds.example/cancel"]);
    for (const h of f.flagged) for (const e of h.evidence) {
      expect(e.engine).toBe("Recorded answers (test fixture)");
      expect(e.question).toMatch(/Brindlewood/);
      expect(e.askedAt).toBe("2026-12-12T10:00:00.000Z");
      expect(e.clip.length).toBeGreaterThan(0);
    }
    expect(f.questions).toBe(8);
    expect(f.failed).toBe(0);
  });

  it("a failing engine stores a fixed sentence per question and does not throw", async () => {
    const answers = await askPanel([RecordedEngine.failing("HTTP 500 with secret-ish detail")], loadPanel(), "Brindlewood");
    expect(answers).toHaveLength(8);
    for (const a of answers) {
      expect(a.error).toBe("the assistant did not answer");
      expect(JSON.stringify(a)).not.toContain("secret-ish");
    }
  });
});
