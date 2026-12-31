import { describe, expect, it } from "vitest";
import { CHECKS } from "@/lib/checks/registry";
import { fixtureAgents, fixtureExpected, fixtureSnapshot, listFixtures } from "@/lib/fixtures";
import { loadAgents } from "@/lib/rules";
import { fixInputs, templateFix } from "@/lib/fixlist";
import { scanSnapshot } from "@/lib/scan";
import agentsJson from "../rules/agents.json";

const fixtures = listFixtures();

describe("fixture sites", () => {
  it("has at least 8 fixtures covering every site type", () => {
    expect(fixtures.length).toBeGreaterThanOrEqual(8);
    const types = new Set(fixtures.map((f) => fixtureExpected(f).siteType));
    expect([...types].sort()).toEqual(["ecommerce", "event", "other", "service"]);
  });

  it.each(fixtures)("%s matches expected.json", (name) => {
    const expected = fixtureExpected(name);
    const card = scanSnapshot(fixtureSnapshot(name), { agents: fixtureAgents() });
    expect(card.siteType).toBe(expected.siteType);
    expect(Object.keys(expected.checks).sort()).toEqual(CHECKS.map((c) => c.id).sort());
    const statuses = Object.fromEntries(card.checks.map((c) => [c.id, c.status]));
    expect(statuses).toEqual(expected.checks);
    expect(card.categories).toEqual(expected.categories);
    expect(card.overall).toBe(expected.overall);
  });

  it.each(fixtures)("%s: every non-N/A result carries evidence", (name) => {
    const card = scanSnapshot(fixtureSnapshot(name), { agents: fixtureAgents() });
    for (const c of card.checks) {
      expect(c.evidence.length, `${name} ${c.id}`).toBeGreaterThan(0);
      for (const e of c.evidence) expect(e.detail.length).toBeGreaterThan(0);
    }
  });

  it("uses no real company names or real domains (only .example hosts)", () => {
    for (const name of fixtures) {
      const s = fixtureSnapshot(name);
      for (const p of s.pages) expect(new URL(p.url).hostname.endsWith(".example")).toBe(true);
      expect(new URL(s.url).hostname.endsWith(".example")).toBe(true);
    }
  });
});

describe("real agent list (rules/agents.json)", () => {
  const a2With = (body: string) => {
    const snap = structuredClone(fixtureSnapshot("good-shop"));
    snap.robots = { ...snap.robots!, status: 200, body };
    return scanSnapshot(snap).checks.find((c) => c.id === "A2")!;
  };

  it("A2 is not-applicable with an empty agent list (D-10)", () => {
    const card = scanSnapshot(fixtureSnapshot("ai-blocking-shop"), { agents: [] });
    const a2 = card.checks.find((c) => c.id === "A2")!;
    expect(a2.status).toBe("not-applicable");
  });

  it("the shipped list loads, is not empty, and every entry has token, operator, source and verifiedOn (D-230)", () => {
    const agents = loadAgents();
    expect(agents.length).toBeGreaterThan(0);
    for (const a of agents) {
      expect(a.token, a.token).toMatch(/^[A-Za-z][A-Za-z-]*$/); // plain ASCII, as robots.txt needs it
      expect(a.operator.trim(), a.token).not.toBe("");
      expect(a.source, a.token).toMatch(/^https:\/\//);
      expect(a.verifiedOn, a.token).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(a.verifiedOn <= agentsJson.lastReviewed, a.token).toBe(true);
    }
    expect(new Set(agents.map((a) => a.token.toLowerCase())).size).toBe(agents.length);
  });

  const scored = loadAgents().filter((a) => !a.informational).map((a) => a.token);
  const informational = loadAgents().filter((a) => a.informational).map((a) => a.token);
  const block = (tokens: string[]) => `${tokens.map((t) => `User-agent: ${t}`).join("\n")}\nDisallow: /\n\nUser-agent: *\nAllow: /\n`;

  it("the agents that are listed for information and not scored are the seven Shane chose (D-234)", () => {
    expect([...informational].sort()).toEqual(["Amazonbot", "Applebot-Extended", "CCBot", "ClaudeBot", "GPTBot", "Google-Extended", "meta-externalagent"]);
    expect(scored.length).toBeGreaterThan(0);
  });

  it.each(informational)("blocking only %s passes A2 and is named for information (D-235)", (token) => {
    const a2 = a2With(block([token]));
    expect(a2.status).toBe("pass");
    expect(a2.evidence).toHaveLength(2);
    expect(a2.evidence[1]).toMatchObject({ summary: true, passed: true });
    expect(a2.evidence[1]!.detail).toContain(`not scored: robots.txt also blocks ${token},`);
  });

  it("informational agents never change the status: every scored agent blocked is a fail, one is partial (D-235)", () => {
    expect(a2With(block(scored)).status).toBe("fail");
    expect(a2With(block([scored[0]!, ...informational])).status).toBe("partial");
    expect(a2With(block(informational)).status).toBe("pass");
  });

  it("the fix for A2 quotes scored agents only, not the information line (D-235)", () => {
    const snap = structuredClone(fixtureSnapshot("good-shop"));
    snap.robots = { ...snap.robots!, status: 200, body: block(["OAI-SearchBot", "GPTBot"]) };
    const fix = fixInputs(scanSnapshot(snap)).filter((i) => i.checkId === "A2").map((i) => templateFix(i))[0]!;
    expect(fix.why).toContain("OAI-SearchBot");
    expect(fix.why).not.toContain("GPTBot");
  });

  it.each(scored)("a robots.txt that blocks only %s is reported by A2 with the shipped list", (token) => {
    const a2 = a2With(`User-agent: ${token}\nDisallow: /\n\nUser-agent: *\nAllow: /\n`);
    expect(a2.status).toBe("partial");
    expect(a2.evidence).toHaveLength(1);
    expect(a2.evidence[0]).toMatchObject({ line: 2, detail: `${token} is blocked from / (rule "Disallow: /")` });
  });

  it("A2 passes when no listed agent is blocked and fails when every one is, with the shipped list", () => {
    expect(a2With("User-agent: *\nAllow: /\n").status).toBe("pass");
    expect(a2With("User-agent: *\nDisallow: /\n").status).toBe("fail");
  });
});
