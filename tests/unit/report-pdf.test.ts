import { describe, expect, it } from "vitest";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { CATEGORIES, type Category } from "@/lib/checks/types";
import { fixtureAgents, fixtureSnapshot } from "@/lib/fixtures";
import { generateFixList } from "@/lib/fixlist";
import { BRAND } from "@/lib/report/brand";
import { formatScore, letterFor } from "@/lib/report/grade";
import { LIGHT_TOKENS } from "@/lib/report/tokens";
import { REPORT_TEXT } from "@/lib/report/words";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { inflateSync } from "node:zlib";
import { pdfFileName, pdfSafe, renderReportPdf, wrapText, type PdfReportInput } from "@/lib/report/pdf";
import { scanSnapshot } from "@/lib/scan";
import { pdfPageTexts, pdfText } from "../helpers/pdf-text";

const crawl = { pageRequests: 6, assetRequests: 2, blockedBrowserRequests: 3, skipped: [{ url: "https://x.example/admin", reason: "disallowed by robots.txt" }], notes: ["a note"] };

async function input(name: string): Promise<PdfReportInput> {
  const card = scanSnapshot(fixtureSnapshot(name), { agents: fixtureAgents() });
  return { finalUrl: card.url, scorecard: card, fixList: await generateFixList(card), crawl };
}

describe("PDF export (D-37)", () => {
  it.each(["good-shop", "js-only-shop", "walled-shop", "captcha-event", "other-site"])("%s: a valid PDF with the whole report on it", async (name) => {
    const inp = await input(name);
    const bytes = await renderReportPdf(inp);
    expect(Buffer.from(bytes.subarray(0, 5)).toString()).toBe("%PDF-");
    const doc = await PDFDocument.load(bytes);
    const pages = pdfPageTexts(bytes);
    expect(pages.length).toBe(doc.getPageCount());
    const text = pdfText(bytes);
    expect(text).toContain(inp.finalUrl);
    // PRD-05 requirement 6: the score is written as on the web page, "65.1 / 100" (was formatOutOf100, "65.1/100")
    expect(text).toContain(inp.scorecard.overall === null ? "n/a" : `${formatScore(inp.scorecard.overall)} / 100`);
    for (const k of Object.keys(CATEGORIES) as Category[]) {
      expect(text).toContain(CATEGORIES[k]);
      expect(text).toContain(letterFor(inp.scorecard.categories[k]));
    }
    for (const c of inp.scorecard.checks) expect(text).toMatch(new RegExp(`\\b${c.id}\\b`));
    for (const f of inp.fixList.items) expect(text.replace(/\n/g, " ")).toContain(pdfSafe(f.title).slice(0, 30));
    if (inp.fixList.items.length === 0) expect(text).toContain("Nothing to fix");
    expect(text).toContain("disallowed by robots.txt");
  });

  it("every page carries the Lab Intelligence wordmark, the address and a page number (D-33)", async () => {
    const bytes = await renderReportPdf(await input("js-only-shop"));
    const pages = pdfPageTexts(bytes);
    expect(pages.length).toBeGreaterThan(1);
    pages.forEach((p, i) => {
      expect(p).toContain(BRAND.wordmark);
      expect(p).toContain(BRAND.address);
      expect(p).toContain(`Page ${i + 1} of ${pages.length}`);
    });
    const doc = await PDFDocument.load(bytes);
    expect(doc.getAuthor()).toBe("Lab Intelligence");
  });

  it("dates come from the scan, not the clock, and the same report renders the same text", async () => {
    const inp = await input("good-event");
    const a = await renderReportPdf(inp);
    const b = await renderReportPdf(inp);
    expect(pdfText(a)).toBe(pdfText(b));
    const doc = await PDFDocument.load(a, { updateMetadata: false });
    expect(doc.getCreationDate()?.toISOString()).toBe(new Date(inp.scorecard.fetchedAt).toISOString());
  });

  it("a very long report paginates instead of running off the page", async () => {
    const inp = await input("js-only-shop");
    const many = Array.from({ length: 60 }, (_, i) => ({ ...inp.fixList.items[0]!, checkId: `B1`, title: `Long item ${i}`, why: "word ".repeat(120), how: "x".repeat(400) }));
    const bytes = await renderReportPdf({ ...inp, fixList: { ...inp.fixList, items: many } });
    const text = pdfText(bytes);
    expect(text).toContain("Long item 59");
    expect(pdfPageTexts(bytes).length).toBeGreaterThan(5);
  });

  it("text outside Latin-1 is replaced, not thrown", async () => {
    expect(pdfSafe("“Fix” → now ≤ 2 … 日本 ✓")).toBe('"Fix" -> now <= 2 ... ?? ?');
    const inp = await input("js-only-shop");
    const item = { ...inp.fixList.items[0]!, title: "Ajoutez « prix » — 日本語 ✓" };
    const bytes = await renderReportPdf({ ...inp, fixList: { ...inp.fixList, items: [item] } });
    expect(pdfText(bytes)).toContain("Ajoutez « prix » - ??? ?");
  });

  it("wraps long words (URLs) by character within the width", async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const url = "https://example.test/" + "a".repeat(300);
    const lines = wrapText(`see ${url} now`, font, 10, 200);
    expect(lines.length).toBeGreaterThan(3);
    for (const l of lines) expect(font.widthOfTextAtSize(l, 10)).toBeLessThanOrEqual(200);
    expect(lines.join("").replace(/\s/g, "")).toBe(`see${url}now`);
  });

  it("wraps a very long unbroken token quickly (review 2026-11-20, CQ-4: was cubic, 8,000 chars took about a minute)", async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const long = "W".repeat(8000);
    const t0 = performance.now();
    const lines = wrapText(`heading ${long} end`, font, 9, 300);
    expect(performance.now() - t0).toBeLessThan(1000);
    for (const l of lines) expect(font.widthOfTextAtSize(l, 9)).toBeLessThanOrEqual(300);
    expect(lines.join("").replace(/\s/g, "")).toBe(`heading${long}end`);
  });

  it("cuts long tokens at exactly the same places as the original character-by-character loop (D-37 output unchanged)", async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    // the pre-2026-11-20 algorithm, kept here as the reference
    const reference = (text: string, size: number, width: number): string[] => {
      const words = text.split(" ").filter((w) => w.length > 0);
      const out: string[] = [];
      let line = "";
      const fits = (s: string) => font.widthOfTextAtSize(s, size) <= width;
      for (let word of words) {
        const candidate = line ? `${line} ${word}` : word;
        if (fits(candidate)) {
          line = candidate;
          continue;
        }
        if (line) out.push(line);
        line = "";
        while (!fits(word)) {
          let n = word.length - 1;
          while (n > 1 && !fits(word.slice(0, n))) n--;
          out.push(word.slice(0, n));
          word = word.slice(n);
        }
        line = word;
      }
      if (line) out.push(line);
      return out.length ? out : [""];
    };
    const samples = [
      "see https://example.test/" + "a".repeat(300) + " now",
      "Wi" + "lIW.-/".repeat(60) + " tail words here",
      "short words only, nothing long at all in this sentence of evidence",
      "x".repeat(5),
      "",
    ];
    for (const s of samples) for (const [size, width] of [[10, 200], [8, 60], [9, 7]] as const) expect(wrapText(s, font, size, width)).toEqual(reference(s, size, width));
  });

  it("names the file after the host and the scan day", () => {
    expect(pdfFileName("https://shop.example/products/1", "2026-11-18T10:00:00.000Z")).toBe("crawlspace-shop.example-2026-11-18.pdf");
    expect(pdfFileName("not a url", "?")).toBe("crawlspace-report-undated.pdf");
  });
});

/** Text runs of each page: the text, its font (bold or not), its fill colour and its baseline. */
function pdfRuns(bytes: Uint8Array): { text: string; bold: boolean; rgb: string; y: number }[][] {
  const raw = Buffer.from(bytes).toString("latin1");
  const pages: { text: string; bold: boolean; rgb: string; y: number }[][] = [];
  for (const m of raw.matchAll(/stream\r?\n([\s\S]*?)endstream/g)) {
    let data = Buffer.from(m[1]!, "latin1");
    try {
      data = inflateSync(data);
    } catch {
      continue;
    }
    const s = data.toString("latin1");
    if (!/\bBT\b/.test(s)) continue;
    const runs: { text: string; bold: boolean; rgb: string; y: number }[] = [];
    for (const b of s.matchAll(/BT([\s\S]*?)ET/g)) {
      const body = b[1]!;
      const rgb = /([\d.]+ [\d.]+ [\d.]+) rg/.exec(body)?.[1] ?? "";
      const font = /\/(\S+) [\d.]+ Tf/.exec(body)?.[1] ?? "";
      const y = Number(/1 0 0 1 [\d.]+ ([\d.]+) Tm/.exec(body)?.[1] ?? NaN);
      const text = [...body.matchAll(/<([0-9A-Fa-f]*)>\s*Tj/g)].map((t) => Buffer.from(t[1]!, "hex").toString("latin1")).join("");
      runs.push({ text, bold: /Bold/.test(font), rgb, y });
    }
    pages.push(runs);
  }
  return pages;
}

/** y of every line drawn with `x y m x y l` on each page. */
function pdfLineYs(bytes: Uint8Array): number[][] {
  const raw = Buffer.from(bytes).toString("latin1");
  const out: number[][] = [];
  for (const m of raw.matchAll(/stream\r?\n([\s\S]*?)endstream/g)) {
    let data: Buffer;
    try {
      data = inflateSync(Buffer.from(m[1]!, "latin1"));
    } catch {
      continue;
    }
    const s = data.toString("latin1");
    if (!/\bBT\b/.test(s)) continue;
    out.push([...s.matchAll(/[\d.]+ ([\d.]+) m\s+[\d.]+ ([\d.]+) l/g)].filter((l) => l[1] === l[2]).map((l) => Number(l[1])));
  }
  return out;
}

const rgbOf = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).join(" ");

describe("PDF polish (PRD-05 requirement 6; review 2026-11-20, DS-9)", () => {
  it("no page after the first starts with a divider line above its first text", async () => {
    const inp = await input("js-only-shop");
    const many = Array.from({ length: 30 }, (_, i) => ({ ...inp.scorecard.checks[i % inp.scorecard.checks.length]!, id: `${inp.scorecard.checks[i % inp.scorecard.checks.length]!.id}` }));
    for (const card of [inp.scorecard, { ...inp.scorecard, checks: [...inp.scorecard.checks, ...many] }]) {
      const bytes = await renderReportPdf({ ...inp, scorecard: card });
      const runs = pdfRuns(bytes);
      const lines = pdfLineYs(bytes);
      expect(runs.length).toBeGreaterThan(1);
      runs.forEach((page, i) => {
        if (i === 0) return;
        const body = page.filter((r) => r.y < 780 && r.y > 100);
        const firstText = Math.max(...body.map((r) => r.y));
        const above = lines[i]!.filter((y) => y > firstText && y < 790);
        expect(above, `page ${i + 1}`).toEqual([]);
      });
    }
  });

  it('"Fix:" is bold and the how-to text after it is not', async () => {
    const inp = await input("js-only-shop");
    const bytes = await renderReportPdf(inp);
    const runs = pdfRuns(bytes).flat();
    const fix = runs.filter((r) => r.text === "Fix:");
    expect(fix.length).toBe(inp.fixList.items.length);
    for (const r of fix) expect(r.bold).toBe(true);
    const next = runs[runs.indexOf(fix[0]!) + 1]!;
    expect(next.bold).toBe(false);
    expect(next.y).toBe(fix[0]!.y);
    expect(pdfSafe(inp.fixList.items[0]!.how)).toContain(next.text.trim().split(" ")[0]!);
  });

  it('scores are written as on the web page: "59.4 / 100", never "59.4/100"', async () => {
    const inp = await input("js-only-shop");
    const text = pdfText(await renderReportPdf(inp));
    expect(text).toContain(`${formatScore(inp.scorecard.overall)} / 100`);
    expect(text).not.toMatch(/\d\/100/);
  });

  it("section headings use the ink token, as on the web page, and not the accent", async () => {
    const inp = await input("js-only-shop");
    const runs = pdfRuns(await renderReportPdf(inp)).flat();
    for (const h of [REPORT_TEXT.fixesHeading, "Every check", "How this site was read"]) {
      const r = runs.find((x) => x.text === h)!;
      expect(r, h).toBeDefined();
      expect(r.rgb, h).toBe(rgbOf(LIGHT_TOKENS.ink));
    }
    expect(runs.some((r) => r.rgb === rgbOf(LIGHT_TOKENS.accent))).toBe(false);
  });

  it("the PDF's colours are the light tokens of globals.css", () => {
    const css = readFileSync(join(__dirname, "..", "..", "src/app/globals.css"), "utf8");
    const rootBlock = /:root\s*\{([\s\S]*?)\n\}/.exec(css)![1]!;
    for (const [name, hexValue] of Object.entries(LIGHT_TOKENS)) {
      const cssName = `--${name.replace(/[A-Z0-9]/g, (c) => `-${c.toLowerCase()}`)}`;
      const v = new RegExp(`${cssName}:\\s*(#[0-9a-fA-F]{6});`).exec(rootBlock)?.[1];
      expect(v?.toLowerCase(), cssName).toBe(hexValue.toLowerCase());
    }
  });
});
