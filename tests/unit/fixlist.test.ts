import { describe, expect, it } from "vitest";
import { CHECKS } from "@/lib/checks/registry";
import { fixtureAgents, fixtureSnapshot, listFixtures } from "@/lib/fixtures";
import { buildPrompt, fixInputs, generateFixList, inputUrls, RecordedModel, templateFix, TEMPLATES, templateFixList } from "@/lib/fixlist";
import { loadWeights } from "@/lib/rules";
import { scanSnapshot } from "@/lib/scan";

const card = (name: string) => scanSnapshot(fixtureSnapshot(name), { agents: fixtureAgents() });

describe("fix-list templates (no API key)", () => {
  it("has exactly one template per rubric check ID", () => {
    expect(Object.keys(TEMPLATES).sort()).toEqual(CHECKS.map((c) => c.id).sort());
    expect(Object.keys(TEMPLATES).sort()).toEqual(Object.keys(loadWeights().checks).sort());
  });

  it.each(listFixtures())("%s: one template fix per failed/partial check, none for pass or N/A", async (name) => {
    const c = card(name);
    const list = await generateFixList(c); // no model → templates
    const want = c.checks.filter((k) => k.status === "fail" || k.status === "partial").map((k) => k.id);
    expect(list.items.map((i) => i.checkId).sort()).toEqual([...want].sort());
    expect(list.items.every((i) => i.source === "template")).toBe(true);
    expect(list.source).toBe("template");
    const urls = inputUrls(fixInputs(c));
    for (const i of list.items) for (const u of i.evidenceUrls) expect(urls.has(u)).toBe(true);
    if (want.length) expect(list.note).toMatch(/no language model/);
  });

  it("ranks templates by points lost, ties in rubric order", () => {
    const list = templateFixList(card("js-only-shop"));
    // B1 fail w4, E1 fail w3, B2 fail w2, C2 partial w4 (2), D2 fail w1, C1 partial w2 (1), C4 partial w1 (0.5), D1 fail w0.5
    expect(list.items.map((i) => i.checkId)).toEqual(["B1", "E1", "B2", "C2", "C1", "D2", "C4", "D1"]);
  });

  it("is deterministic", async () => {
    expect(await generateFixList(card("walled-shop"))).toEqual(await generateFixList(card("walled-shop")));
  });

  it("labels heuristic and proposed-convention checks in their template text", () => {
    expect(TEMPLATES.D1!.title).toMatch(/proposed convention/);
    expect(TEMPLATES.E1!.why).toMatch(/heuristic/);
    expect(TEMPLATES.E3!.why).toMatch(/heuristic/);
  });

  it("a site with nothing to fix gets an empty list and the model is not called", async () => {
    const model = new RecordedModel("{}");
    const list = await generateFixList(card("good-shop"), { model });
    expect(list.items).toEqual([]);
    expect(model.prompts).toHaveLength(0);
  });
});

describe("fix-list prompt", () => {
  it("contains only failed/partial checks, their evidence URLs, and the hard rules", () => {
    const c = card("broken-jsonld-shop");
    const p = buildPrompt(c.url, fixInputs(c));
    const payload = JSON.parse(p.user.slice(p.user.indexOf("{")));
    expect(payload.allowedCheckIds).toEqual(["A3", "C1", "C2", "D1", "D2", "E2"]);
    expect(payload.allowedUrls).toContain("https://broken-jsonld-shop.example/cart");
    expect(p.user).not.toMatch(/"checkId": "A1"/);
    expect(p.system).toMatch(/Never invent a check/);
    expect(p.system).toMatch(/Only cite URLs that appear in the input evidence/);
    expect(buildPrompt(c.url, fixInputs(c))).toEqual(p);
  });
});

// PRD-04 requirements 1 and 2 (acceptance 1 and 2; review 2026-11-20, UX-2 / DS-6): a template never contradicts itself.
describe("template fixes quote only what is not passing (PRD-04 requirements 1-2)", () => {
  const all = listFixtures().map((name) => ({ name, c: card(name) }));

  it("acceptance 1: no template fix on any fixture contains 'Found:' or '(partly passing)'", () => {
    let seen = 0;
    for (const { c } of all)
      for (const f of templateFixList(c).items) {
        seen++;
        for (const t of [f.title, f.why, f.how]) {
          expect(t).not.toContain("Found:");
          expect(t).not.toContain("(partly passing)");
          expect(t).not.toMatch(/partly passing\)/i);
        }
      }
    expect(seen).toBeGreaterThan(20);
  });

  it("every evidence item of a pass, partial or fail result says whether it passed; N/A items do not", () => {
    for (const { name, c } of all)
      for (const k of c.checks)
        for (const e of k.evidence) {
          if (k.status === "not-applicable") expect(e.passed, `${name} ${k.id}`).toBeUndefined();
          else expect(typeof e.passed, `${name} ${k.id} "${e.detail}"`).toBe("boolean");
          // B2 and E3 judge page by page while their status comes from the site as a whole, so one page may differ
          if (k.status === "pass" && k.id !== "B2") expect(e.passed, `${name} ${k.id}`).toBe(true);
          if (k.status === "fail" && k.id !== "E3" && k.id !== "B2") expect(e.passed, `${name} ${k.id} "${e.detail}"`).toBe(false);
        }
  });

  it("a partial or failed check always has at least one item that is not passing, and a fix never quotes a passing one", () => {
    for (const { name, c } of all) {
      const list = templateFixList(c);
      for (const k of c.checks.filter((x) => x.status === "partial" || x.status === "fail")) {
        const failing = k.evidence.filter((e) => e.passed === false && !e.summary);
        const passing = k.evidence.filter((e) => e.passed === true);
        expect(failing.length, `${name} ${k.id}`).toBeGreaterThan(0);
        const fix = list.items.find((f) => f.checkId === k.id)!;
        for (const p of passing) expect(fix.why, `${name} ${k.id}`).not.toContain(p.detail);
        expect(fix.why).toContain(failing[0]!.detail);
        const failingUrls = new Set(failing.flatMap((e) => (e.url ? [e.url] : [])));
        for (const u of fix.evidenceUrls) expect([...failingUrls].some((f) => f === u || new URL(f).href === u), `${name} ${k.id} ${u}`).toBe(true);
      }
    }
  });

  it("acceptance 2: a partial E1 names only the failing call to action and says on how many pages it passed", () => {
    const c = card("good-shop");
    const e1 = c.checks.find((k) => k.id === "E1")!;
    expect(e1.status).toBe("pass");
    const u = (p: string) => `https://good-shop.example${p}`;
    const fix = templateFix({
      checkId: "E1",
      title: e1.title,
      category: "E",
      status: "partial",
      weight: e1.weight,
      evidence: [
        { url: u("/p/1"), detail: 'CTA is <button> "Add to cart"', passed: true },
        { url: u("/p/2"), detail: "no add-to-cart / register control found", passed: false },
        { url: u("/p/3"), detail: 'CTA is <button> "Add to cart"', passed: true },
      ],
    });
    expect(fix.why).toBe(`${TEMPLATES.E1!.why} Passed on 2 of 3 pages. Not passing: no add-to-cart / register control found.`);
    expect(fix.why).not.toContain("<button>");
    expect(fix.evidenceUrls).toEqual([u("/p/2")]);
  });

  it("a partial check that cannot be counted in pages says 'Partly passing: see the evidence in Every check.'", () => {
    const fix = templateFix({ checkId: "A1", title: "t", category: "A", status: "partial", weight: 1, evidence: [{ url: "https://x.example/robots.txt", detail: "robots.txt returned 404", passed: false }] });
    expect(fix.why).toBe(`${TEMPLATES.A1!.why} Partly passing: see the evidence in Every check. Not passing: robots.txt returned 404.`);
    // no page passed completely: "Passed on 0 of 2 pages" would read as a failure, so the general sentence is used
    const none = templateFix({ checkId: "B1", title: "t", category: "B", status: "partial", weight: 1, evidence: [
      { url: "https://x.example/a", detail: "name ok", passed: true }, { url: "https://x.example/a", detail: "price missing", passed: false },
      { url: "https://x.example/b", detail: "name ok", passed: true }, { url: "https://x.example/b", detail: "price missing", passed: false },
    ] });
    expect(none.why).toContain("Partly passing: see the evidence in Every check.");
    expect(none.why).not.toMatch(/Passed on/);
  });

  it("a failed check says nothing about passing, and more than three findings end in an ellipsis", () => {
    const ev = Array.from({ length: 5 }, (_, i) => ({ url: `https://x.example/f${i}`, detail: `field ${i} has no label`, passed: false }));
    const fix = templateFix({ checkId: "E2", title: "t", category: "E", status: "fail", weight: 1, evidence: ev });
    expect(fix.why).toBe(`${TEMPLATES.E2!.why} Not passing: field 0 has no label; field 1 has no label; field 2 has no label; ….`);
  });

  it("evidence stored before the flag existed (no `passed`) is not quoted and not counted", () => {
    const fix = templateFix({ checkId: "E1", title: "t", category: "E", status: "partial", weight: 1, evidence: [{ url: "https://x.example/a", detail: 'CTA is <button> "Add to cart"' }, { url: "https://x.example/b", detail: "no add-to-cart / register control found" }] });
    expect(fix.why).toBe(`${TEMPLATES.E1!.why} Partly passing: see the evidence in Every check.`);
  });
});
