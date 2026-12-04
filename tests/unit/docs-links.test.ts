import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/** PRD-06 acceptance 4 and 5: docs/DEMO.md names only files that exist, and no stop spotlights A2, /operator or /api/health. */
const root = join(__dirname, "..", "..");
const demo = readFileSync(join(root, "docs/DEMO.md"), "utf8");

/** Repository paths written in backticks or as markdown links: anything with a "/" that looks like a file or folder. */
function namedPaths(md: string): string[] {
  const out = new Set<string>();
  for (const m of md.matchAll(/`([^`\s]+)`/g)) out.add(m[1]!);
  for (const m of md.matchAll(/\]\(([^)\s#]+)(?:#[^)]*)?\)/g)) out.add(m[1]!);
  return [...out].filter((p) => !/^(https?:|mailto:)/.test(p) && /^(\.\.\/|\.\/)?[\w.-]+\/[\w./-]*$/.test(p) && !p.startsWith("/"));
}

/** The rows of the walk-through table (the stops). */
function stops(md: string): string[] {
  const section = md.split(/^## The walk-through\s*$/m)[1]?.split(/^## /m)[0] ?? "";
  return section.split("\n").filter((l) => /^\|\s*\d+\s*\|/.test(l));
}

describe("docs/DEMO.md (PRD-06)", () => {
  it("every repository path it names exists", () => {
    const paths = namedPaths(demo);
    expect(paths.length).toBeGreaterThan(3);
    const missing = paths.filter((p) => !existsSync(join(root, "docs", p)) && !existsSync(join(root, p.replace(/^(\.\.\/)+/, ""))));
    expect(missing).toEqual([]);
  });

  it("has about six stops", () => {
    const s = stops(demo);
    expect(s.length).toBeGreaterThanOrEqual(5);
    expect(s.length).toBeLessThanOrEqual(7);
  });

  it("no stop spotlights A2, the operator page or the health route", () => {
    for (const row of stops(demo)) {
      expect(row, row.slice(0, 60)).not.toMatch(/\bA2\b/);
      expect(row, row.slice(0, 60)).not.toContain("/operator");
      expect(row, row.slice(0, 60)).not.toContain("/api/health");
    }
  });

  it("every stop carries a D-87 mark", () => {
    for (const row of stops(demo)) expect(row, row.slice(0, 60)).toMatch(/verified live|verified locally|not yet clicked through/);
  });

  it("the dropped-suggestions moment, if mentioned, is labelled as the recorded reply of the local demo (D-86)", () => {
    for (const row of stops(demo).filter((r) => /dropped/i.test(r))) expect(row).toMatch(/recorded/i);
  });
});
