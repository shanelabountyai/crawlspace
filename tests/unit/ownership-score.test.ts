import { describe, expect, it } from "vitest";
import {
  BAND_FLOORS_TENTHS,
  bandFor,
  combineBand,
  hubspotOwnershipFields,
  OWNERSHIP_QUESTIONS,
  OWNERSHIP_VERSION,
  OWNERSHIP_WEIGHT,
  parseOwnershipAnswers,
  readOwnershipRecord,
  roundHalfUpDiv,
  scoreOwnership,
  summariseOwnership,
  TECHNICAL_WEIGHT,
  type OwnershipAnswers,
} from "@/lib/ownership";

/** Every question answered with the same option index. */
const all = (i: number): OwnershipAnswers => Object.fromEntries(OWNERSHIP_QUESTIONS.map((q) => [q.id, i]));
/** Option indexes in question order. */
/** Area scores in tenths: people, process, accountability. */
const areas = (s: ReturnType<typeof scoreOwnership>) => [s.pillars.people.tenths, s.pillars.process.tenths, s.pillars.accountability.tenths];
const seq = (...idx: number[]): OwnershipAnswers => Object.fromEntries(OWNERSHIP_QUESTIONS.map((q, i) => [q.id, idx[i]!]));

describe("the questionnaire (PRD-09 section 4)", () => {
  it("has 10 questions, at most 12, each with 4 behaviour options scored 0 to 3", () => {
    expect(OWNERSHIP_QUESTIONS.length).toBe(10);
    expect(OWNERSHIP_QUESTIONS.length).toBeLessThanOrEqual(12);
    for (const q of OWNERSHIP_QUESTIONS) {
      expect(q.options.map((o) => o.points)).toEqual([0, 1, 2, 3]);
      expect(new Set(q.options.map((o) => o.label)).size).toBe(4);
    }
    expect(new Set(OWNERSHIP_QUESTIONS.map((q) => q.id)).size).toBe(10);
  });

  it("covers people, process and accountability", () => {
    const pillars = OWNERSHIP_QUESTIONS.map((q) => q.pillar);
    expect(pillars.filter((p) => p === "people").length).toBe(4);
    expect(pillars.filter((p) => p === "process").length).toBe(3);
    expect(pillars.filter((p) => p === "accountability").length).toBe(3);
  });

  it("weights are 60 / 40 and add up to 100", () => {
    expect(OWNERSHIP_WEIGHT).toBe(60);
    expect(TECHNICAL_WEIGHT).toBe(40);
    expect(OWNERSHIP_WEIGHT + TECHNICAL_WEIGHT).toBe(100);
  });

  it("band floors are 75, 50 and 25 (in tenths)", () => {
    expect(BAND_FLOORS_TENTHS).toEqual([
      { band: "strong", floor: 750 },
      { band: "developing", floor: 500 },
      { band: "early", floor: 250 },
      { band: "not-started", floor: 0 },
    ]);
  });
});

describe("roundHalfUpDiv: integer division rounded half up", () => {
  it.each([
    [17000, 30, 567], // 566.67 → 567
    [5, 10, 1], // 0.5 → 1
    [4, 10, 0],
    [15, 10, 2],
    [0, 30, 0],
    [30000, 30, 1000],
  ])("%i / %i → %i", (a, b, want) => expect(roundHalfUpDiv(a, b)).toBe(want));
});

describe("bandFor", () => {
  it.each([
    [1000, "strong"],
    [750, "strong"],
    [749, "developing"],
    [500, "developing"],
    [499, "early"],
    [250, "early"],
    [249, "not-started"],
    [0, "not-started"],
  ])("%i tenths → %s", (t, band) => expect(bandFor(t)).toBe(band));
});

/**
 * The worked examples of PRD-09 section 6. The PRD's numbers were computed by this code and pasted in; this test pins
 * them so the PRD and the code cannot drift apart.
 */
describe("worked examples (PRD-09 section 6)", () => {
  it("W1: every answer the first option → 0.0, not started; with technical 65.1 → combined 26.0, early", () => {
    const s = scoreOwnership(all(0));
    expect(s).toMatchObject({ points: 0, max: 30, tenths: 0, band: "not-started" });
    expect(areas(s)).toEqual([0, 0, 0]);
    expect(combineBand(s.tenths, 65.1)).toEqual({ ownershipTenths: 0, technicalTenths: 651, tenths: 260, band: "early" });
  });

  it("W2: every answer the last option → 100.0, strong; with technical 34.1 → combined 73.6, developing", () => {
    const s = scoreOwnership(all(3));
    expect(s).toMatchObject({ points: 30, max: 30, tenths: 1000, band: "strong" });
    expect(areas(s)).toEqual([1000, 1000, 1000]);
    expect(combineBand(s.tenths, 34.1)).toEqual({ ownershipTenths: 1000, technicalTenths: 341, tenths: 736, band: "developing" });
  });

  it("W3: mixed answers 2,1,1,0,2,1,0,1,0,1 → 9 of 30 = 30.0, early; with technical 100 → combined 58.0, developing", () => {
    const s = scoreOwnership(seq(2, 1, 1, 0, 2, 1, 0, 1, 0, 1));
    expect(s).toMatchObject({ points: 9, max: 30, tenths: 300, band: "early" });
    expect(s.pillars).toEqual({
      people: { points: 4, max: 12, tenths: 333 },
      process: { points: 3, max: 9, tenths: 333 },
      accountability: { points: 2, max: 9, tenths: 222 },
    });
    expect(combineBand(s.tenths, 100)).toEqual({ ownershipTenths: 300, technicalTenths: 1000, tenths: 580, band: "developing" });
  });

  it("W4: 17 of 30 → 56.7, developing; with technical 65.1 → combined 60.1, developing", () => {
    const s = scoreOwnership(seq(3, 2, 2, 1, 2, 2, 1, 2, 1, 1));
    expect(s).toMatchObject({ points: 17, max: 30, tenths: 567, band: "developing" });
    expect(areas(s)).toEqual([667, 556, 444]);
    expect(combineBand(s.tenths, 65.1)).toEqual({ ownershipTenths: 567, technicalTenths: 651, tenths: 601, band: "developing" });
  });

  it("W5: a strong technical score cannot lift a weak ownership half past the 60 % weight: 3 of 30 = 10.0 with technical 100 → 46.0, early", () => {
    const s = scoreOwnership(seq(1, 0, 0, 1, 0, 0, 1, 0, 0, 0));
    expect(s).toMatchObject({ points: 3, max: 30, tenths: 100, band: "not-started" });
    expect(areas(s)).toEqual([167, 111, 0]);
    expect(combineBand(s.tenths, 100)).toEqual({ ownershipTenths: 100, technicalTenths: 1000, tenths: 460, band: "early" });
  });

  it("W6: 25 of 30 = 83.3, strong; with technical 58.7 → combined 73.5, developing (the half-up boundary: 6×833 + 4×587 = 7346 → 734.6 → 735)", () => {
    const s = scoreOwnership(seq(3, 3, 2, 3, 3, 2, 3, 2, 2, 2));
    expect(s).toMatchObject({ points: 25, max: 30, tenths: 833, band: "strong" });
    expect(areas(s)).toEqual([917, 889, 667]);
    expect(combineBand(s.tenths, 58.7)).toEqual({ ownershipTenths: 833, technicalTenths: 587, tenths: 735, band: "developing" });
  });

  it("W7: no technical score (no check applied to the site) → no combined band", () => {
    expect(scoreOwnership(all(2))).toMatchObject({ points: 20, tenths: 667, band: "developing" });
    expect(areas(scoreOwnership(all(2)))).toEqual([667, 667, 667]);
    expect(combineBand(scoreOwnership(all(2)).tenths, null)).toBeNull();
  });

  it("W8: the band floor is inclusive: 24 of 30 = 80.0 with technical 67.5 → 75.0, strong; with 67.3 → 74.9, developing", () => {
    const s = scoreOwnership(seq(3, 3, 3, 3, 2, 2, 2, 2, 2, 2));
    expect(s).toMatchObject({ points: 24, max: 30, tenths: 800, band: "strong" });
    expect(areas(s)).toEqual([1000, 667, 667]);
    expect(combineBand(s.tenths, 67.5)).toEqual({ ownershipTenths: 800, technicalTenths: 675, tenths: 750, band: "strong" });
    expect(combineBand(s.tenths, 67.3)).toEqual({ ownershipTenths: 800, technicalTenths: 673, tenths: 749, band: "developing" });
  });
});

describe("parseOwnershipAnswers (the form's and the API's input)", () => {
  it("accepts every question answered with 0 to 3, as numbers or digit strings", () => {
    const r = parseOwnershipAnswers(Object.fromEntries(OWNERSHIP_QUESTIONS.map((q) => [q.id, "2"])));
    expect(r).toEqual({ ok: true, answers: all(2) });
    expect(parseOwnershipAnswers(all(3))).toEqual({ ok: true, answers: all(3) });
  });

  it("refuses a missing, out-of-range, fractional or non-numeric answer", () => {
    const base = all(1);
    for (const bad of [undefined, -1, 4, 1.5, "x", "", null, true, "01 ", "1e0"]) {
      const a: Record<string, unknown> = { ...base, [OWNERSHIP_QUESTIONS[3]!.id]: bad };
      expect(parseOwnershipAnswers(a).ok, String(bad)).toBe(false);
    }
    expect(parseOwnershipAnswers(null).ok).toBe(false);
    expect(parseOwnershipAnswers("all of them").ok).toBe(false);
    expect(parseOwnershipAnswers([1, 2]).ok).toBe(false);
  });

  it("ignores keys that are not questions, so nothing else is stored", () => {
    const r = parseOwnershipAnswers({ ...all(0), extra: "<script>", __proto__: { x: 1 } });
    expect(r).toEqual({ ok: true, answers: all(0) });
  });
});

describe("readOwnershipRecord and summariseOwnership", () => {
  it("reads back a stored record of this version and scores it on read", () => {
    const rec = readOwnershipRecord({ version: OWNERSHIP_VERSION, answers: seq(3, 2, 2, 1, 2, 2, 1, 2, 1, 1) });
    expect(rec).not.toBeNull();
    const s = summariseOwnership(rec!, 65.1);
    expect(s).toEqual({
      version: OWNERSHIP_VERSION,
      ownership: { score: 56.7, band: "developing" },
      technical: { score: 65.1 },
      combined: { score: 60.1, band: "developing" },
      weights: { ownership: 60, technical: 40 },
    });
  });

  it("no combined result when the technical score is null", () => {
    const s = summariseOwnership(readOwnershipRecord({ version: OWNERSHIP_VERSION, answers: all(1) })!, null);
    expect(s.combined).toBeNull();
    expect(s.technical).toEqual({ score: null });
  });

  it("an unreadable, other-version or incomplete record reads as not answered", () => {
    expect(readOwnershipRecord(undefined)).toBeNull();
    expect(readOwnershipRecord({ version: 999, answers: all(1) })).toBeNull();
    expect(readOwnershipRecord({ version: OWNERSHIP_VERSION, answers: { [OWNERSHIP_QUESTIONS[0]!.id]: 1 } })).toBeNull();
    expect(readOwnershipRecord("x")).toBeNull();
  });
});

describe("HubSpot fields (PRD-09 section 9), by internal property name", () => {
  it("maps a summary and its answers to the listed contact properties", () => {
    const rec = readOwnershipRecord({ version: OWNERSHIP_VERSION, answers: seq(3, 2, 2, 1, 2, 2, 1, 2, 1, 1) })!;
    const fields = hubspotOwnershipFields(rec, summariseOwnership(rec, 65.1));
    expect(fields).toEqual([
      { objectTypeId: "0-1", name: "crawlspace_ownership_score", value: "56.7" },
      { objectTypeId: "0-1", name: "crawlspace_ownership_band", value: "developing" },
      { objectTypeId: "0-1", name: "crawlspace_technical_score", value: "65.1" },
      { objectTypeId: "0-1", name: "crawlspace_combined_score", value: "60.1" },
      { objectTypeId: "0-1", name: "crawlspace_combined_band", value: "developing" },
      {
        objectTypeId: "0-1",
        name: "crawlspace_ownership_answers",
        value: `v${OWNERSHIP_VERSION};${OWNERSHIP_QUESTIONS.map((q, i) => `${q.id}=${[3, 2, 2, 1, 2, 2, 1, 2, 1, 1][i]}`).join(";")}`,
      },
    ]);
  });

  it("leaves out the technical and combined fields when there is no technical score", () => {
    const rec = readOwnershipRecord({ version: OWNERSHIP_VERSION, answers: all(0) })!;
    const names = hubspotOwnershipFields(rec, summariseOwnership(rec, null)).map((f) => f.name);
    expect(names).toEqual(["crawlspace_ownership_score", "crawlspace_ownership_band", "crawlspace_ownership_answers"]);
  });
});
