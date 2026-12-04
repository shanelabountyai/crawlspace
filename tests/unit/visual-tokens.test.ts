import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * PRD-05 requirement 8 (review 2026-11-20, DS-7): the size, radius and spacing tokens of docs/design/Tokens.dc.html are
 * CSS variables in globals.css, font sizes are in rem, and every declaration uses the variables instead of raw pixels.
 */
const root = join(__dirname, "..", "..");
const css = readFileSync(join(root, "src/app/globals.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const tokensPage = readFileSync(join(root, "docs/design/Tokens.dc.html"), "utf8");

/** Every `prop: value` declaration outside the custom-property definitions. */
function declarations(prop: RegExp): { prop: string; value: string }[] {
  const out: { prop: string; value: string }[] = [];
  for (const m of css.matchAll(/(?<![-\w])([a-z-]+)\s*:\s*([^;{}]+)[;}]/g)) {
    if (prop.test(m[1]!)) out.push({ prop: m[1]!, value: m[2]!.trim() });
  }
  return out;
}

const defined = (name: string) => new RegExp(`${name}\\s*:\\s*([^;]+);`).exec(css)?.[1]?.trim();

describe("design tokens as CSS variables (PRD-05 requirement 8)", () => {
  const scale = /Type scale ([\d ·]+)\./.exec(tokensPage)![1]!.split("·").map((s) => Number(s.trim()));
  const radii = /radius ([\d /]+)\./.exec(tokensPage)![1]!.split("/").map((s) => Number(s.trim()));

  it("the canvas still states the scale this test reads", () => {
    expect(scale).toEqual([13, 15, 17, 20, 24, 30, 40, 88]);
    expect(radii).toEqual([10, 14, 16]);
    expect(tokensPage).toContain("Space on a 4 px grid");
  });

  it("every step of the type scale is a variable in rem (16 px = 1 rem)", () => {
    for (const px of scale) expect(defined(`--text-${px}`), `--text-${px}`).toBe(`${px / 16}rem`);
  });

  it("every radius of the canvas is a variable, plus the pill", () => {
    for (const px of radii) expect(defined(`--radius-${px}`), `--radius-${px}`).toBe(`${px}px`);
    expect(defined("--radius-pill")).toBe("999px");
  });

  it("spacing variables sit on the 4 px grid", () => {
    const spaces = [...css.matchAll(/--space-(\d+)\s*:\s*([^;]+);/g)];
    expect(spaces.length).toBeGreaterThanOrEqual(10);
    for (const [, n, v] of spaces) {
      expect(v!.trim()).toBe(`${n}px`);
      expect(Number(n) % 4, `--space-${n}`).toBe(0);
    }
  });

  it("no font size is written in px: each uses a --text variable", () => {
    const bad = declarations(/^font-size$/).filter((d) => !/^var\(--text-\d+\)$/.test(d.value));
    expect(bad).toEqual([]);
  });

  it("every font-size variable that is used is defined", () => {
    for (const m of css.matchAll(/var\(--text-(\d+)\)/g)) expect(defined(`--text-${m[1]}`), `--text-${m[1]}`).toBeDefined();
  });

  it("every border radius uses a --radius variable (or 0)", () => {
    const bad = declarations(/^border-radius$/).filter((d) => !/^(0|var\(--radius-(\d+|pill)\))$/.test(d.value));
    expect(bad).toEqual([]);
  });

  it("padding, margin and gap use --space variables (or 0 / auto), never raw pixels", () => {
    const bad = declarations(/^(padding|margin|gap|row-gap|column-gap)(-(top|right|bottom|left))?$/).filter(
      (d) => !d.value.split(/\s+/).every((part) => /^(0|auto|var\(--space-\d+\)|-?var\(--space-\d+\))$/.test(part)),
    );
    expect(bad).toEqual([]);
  });

  it("every --space and --radius variable that is used is defined", () => {
    for (const m of css.matchAll(/var\(--(space|radius)-(\w+)\)/g)) expect(defined(`--${m[1]}-${m[2]}`), `--${m[1]}-${m[2]}`).toBeDefined();
  });
});
