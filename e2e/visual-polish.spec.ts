import AxeBuilder from "@axe-core/playwright";
// PRD-05 visual and accessibility polish (review 2026-11-20 ranks 21, 25, 26, 29, 30, 31). Scans walledshop and
// slowshop only: e2e/phase4.spec.ts counts the goodshop rows in the shared e2e database.
import { expect, test, type Page } from "@playwright/test";

const SITES = 7911;
const site = (host: string) => `http://${host}:${SITES}/`;
const PASSWORD = "crawlspace-demo-operator";
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

async function startScan(page: Page, url: string) {
  await page.goto("/");
  await page.getByLabel("Website address").fill(url);
  await page.getByRole("button", { name: "Scan my site" }).click();
  await expect(page).toHaveURL(/\/scans\/[A-Za-z0-9_-]{16}$/);
}

async function walledReport(page: Page): Promise<string> {
  await startScan(page, site("walledshop.test"));
  await expect(page.getByTestId("scan-status")).toHaveAttribute("data-status", "done");
  return page.url().split("/").pop()!;
}

async function axeClean(page: Page, label: string) {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    const r = await new AxeBuilder({ page }).withTags(TAGS).analyze();
    expect(
      r.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`),
      `${label} [${colorScheme}]`,
    ).toEqual([]);
  }
}

async function signIn(page: Page) {
  await page.goto("/operator");
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByTestId("operator")).toBeVisible();
}

test("acceptance 1: operator scans table - every row's actions inside the viewport at 1280 and 1440; no sideways scroll at 390", async ({ page, request }) => {
  // a done scan (Report, PDF, Rerun), a stopped one (no PDF) and a deep link with a long address
  const id = await walledReport(page);
  await startScan(page, site("closed.test"));
  await expect(page.getByTestId("scan-status")).toHaveAttribute("data-status", "failed");
  await startScan(page, `${site("walledshop.test")}a/rather/long/path/that/goes/on/for/a/while/to/test/wrapping?with=query&and=more`);
  await expect(page.getByTestId("scan-status")).toHaveAttribute("data-status", "done");
  expect((await request.post(`/api/scans/${id}/pdf`, { form: { email: "lead@example.com" }, maxRedirects: 0 })).status()).toBeLessThan(400);
  await signIn(page);
  for (const width of [1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const rows = page.getByTestId("operator-scans").locator("tbody tr");
    expect(await rows.count()).toBeGreaterThanOrEqual(3);
    const off = await page.getByTestId("operator-scans").evaluate((t, vw) => {
      const out: string[] = [];
      for (const el of t.querySelectorAll(".actions a, .actions button")) {
        const r = el.getBoundingClientRect();
        if (r.right > vw || r.left < 0) out.push(`${el.textContent} right=${Math.round(r.right)}`);
      }
      const wrap = t.closest(".table-wrap") as HTMLElement;
      if (wrap.scrollWidth > wrap.clientWidth) out.push(`table scrolls sideways: ${wrap.scrollWidth} > ${wrap.clientWidth}`);
      return out;
    }, width);
    expect(off, `${width} px`).toEqual([]);
    // Rerun sits in the same column on every row, with or without a PDF link
    const xs = await rows.getByRole("button", { name: /^Rerun / }).evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().left)));
    expect(new Set(xs).size, `${width} px Rerun x: ${xs.join(", ")}`).toBe(1);
  }
  // review should-fix (D-158): a screen reader hears the category name with each letter
  const grades = page.getByTestId("operator-scans").locator("td.grades").first();
  for (const name of ["Access", "Readable without JS", "Structured data", "Machine guidance", "Actionability", "Speed"]) await expect(grades).toContainText(name);
  await page.setViewportSize({ width: 390, height: 844 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await axeClean(page, "operator at 390");
});

test("acceptance 3: the partial glyph is at least as wide as the pass glyph", async ({ page }) => {
  await walledReport(page);
  const box = async (tone: string) => (await page.locator(`svg.status-glyph[data-glyph="${tone}"]`).first().boundingBox())!;
  await expect(page.locator('svg.status-glyph[data-glyph="pass"]').first()).toBeVisible();
  const glyphs = await page.locator("svg.status-glyph").evaluateAll((els) => [...new Set(els.map((e) => e.getAttribute("data-glyph")))]);
  const pass = await box("pass");
  expect(pass.width).toBeGreaterThanOrEqual(10);
  for (const tone of glyphs.filter((g) => g !== "pass")) {
    const b = await box(tone!);
    expect(b.width, tone!).toBeGreaterThanOrEqual(pass.width);
  }
  expect(glyphs).toContain("partial"); // walled-shop has partial results (fixtures/sites/walled-shop/expected.json)
});

test("acceptance 4: six category cards on one row at 1280", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await walledReport(page);
  const tops = await page.locator(".categories > .cat").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
  expect(tops.length).toBe(6);
  expect(new Set(tops).size).toBe(1);
  // review should-fix (D-158): from the 1200 px breakpoint up, every grade stays inside its card
  for (const width of [1200, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const out = await page.locator(".categories > .cat").evaluateAll((els) =>
      els.filter((c) => {
        const g = c.querySelector(".cat-grade")!.getBoundingClientRect();
        const r = c.getBoundingClientRect();
        return g.right > r.right - 1 || c.scrollWidth > c.clientWidth;
      }).map((c) => c.getAttribute("data-testid")),
    );
    expect(out, `${width} px`).toEqual([]);
    expect(new Set(await page.locator(".categories > .cat").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)))).size, `${width} px`).toBe(1);
  }
});

// Phone.dc.html header: 12 px padding, a 44 px target, 12 px padding and a 1 px bottom border = 69 px (the PRD's "68 px row" without the border)
const PHONE_HEADER = 69;

test("acceptance 5: the phone header is one row no taller than the artboard's, on the form and the report", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  expect((await page.getByTestId("brand-header").boundingBox())!.height).toBeLessThanOrEqual(PHONE_HEADER);
  await walledReport(page);
  const header = (await page.getByTestId("brand-header").boundingBox())!;
  expect(header.height).toBeLessThanOrEqual(PHONE_HEADER);
  // CI's Chromium falls back to a wider font than a laptop with Inter (CI saw 121 px): hold the row with DejaVu Sans too
  await page.addStyleTag({ content: '* { font-family: "DejaVu Sans", sans-serif !important; }' });
  expect((await page.getByTestId("brand-header").boundingBox())!.height, "DejaVu Sans").toBeLessThanOrEqual(PHONE_HEADER);
  const brand = (await page.getByTestId("brand-header").locator(".brand").boundingBox())!;
  const action = (await page.getByTestId("brand-header").getByRole("link", { name: "Scan another site" }).boundingBox())!;
  expect(Math.abs(brand.y + brand.height / 2 - (action.y + action.height / 2))).toBeLessThanOrEqual(2);
  expect(action.height).toBeGreaterThanOrEqual(44);
  // one width rule at phone: a form's submit button fills its row (scan form and PDF gate)
  for (const name of ["Download PDF"]) {
    const b = (await page.getByRole("button", { name }).boundingBox())!;
    const row = (await page.getByRole("button", { name }).locator("xpath=..").boundingBox())!;
    expect(Math.round(b.width), name).toBe(Math.round(row.width));
  }
  await page.goto("/");
  const b = (await page.getByRole("button", { name: "Scan my site" }).boundingBox())!;
  const row = (await page.getByRole("button", { name: "Scan my site" }).locator("xpath=..").boundingBox())!;
  expect(Math.round(b.width)).toBe(Math.round(row.width));
  // review must-fix (D-158): at 320 px the header may wrap, but the brand text never runs under the action
  await page.setViewportSize({ width: 320, height: 800 });
  await walledReport(page);
  const clash = await page.getByTestId("brand-header").evaluate((h) => {
    const name = h.querySelector(".brand-name")!;
    const r = document.createRange();
    r.selectNodeContents(name);
    const text = r.getBoundingClientRect();
    const box = name.getBoundingClientRect();
    const btn = h.querySelector(".btn")!.getBoundingClientRect();
    const overlap = text.right > btn.left && text.left < btn.right && text.bottom > btn.top && text.top < btn.bottom;
    return { overlap, clipped: text.width > box.width + 1 };
  });
  expect(clash).toEqual({ overlap: false, clipped: false });
});

test("acceptance 6: the PDF panel's heading does not move when the gate shows an error", async ({ page }) => {
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await walledReport(page);
    const heading = page.getByRole("heading", { name: "Take this report to your team" });
    const panel = page.getByTestId("pdf-gate");
    const before = (await heading.boundingBox())!.y - (await panel.boundingBox())!.y;
    await page.getByLabel("Work email").fill("not-an-email");
    await page.getByRole("button", { name: "Download PDF" }).click();
    await expect(page.getByTestId("pdf-error")).toBeVisible();
    const after = (await heading.boundingBox())!.y - (await panel.boundingBox())!.y;
    expect(Math.abs(after - before), `${width} px`).toBeLessThanOrEqual(1);
  }
});

test("acceptance 8: only one live region changes while a scan goes from progress to the report", async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __live: Map<Element, string[]> };
    w.__live = new Map();
    const look = () => {
      for (const el of document.querySelectorAll('[aria-live], [role="status"], [role="alert"], [role="log"]')) {
        const seen = w.__live.get(el) ?? [];
        const t = (el.textContent ?? "").trim();
        if (seen[seen.length - 1] !== t) seen.push(t);
        w.__live.set(el, seen);
      }
    };
    new MutationObserver(look).observe(document, { subtree: true, childList: true, characterData: true, attributes: true });
  });
  await startScan(page, site("slowshop.test"));
  await expect(page.getByTestId("scan-progress")).toBeVisible();
  expect(await page.getByTestId("scan-progress").locator('[role="status"], [aria-live]').count()).toBe(0);
  await expect(page.getByTestId("scan-status")).toHaveAttribute("data-status", "done");
  await page.waitForTimeout(300);
  const changed = await page.evaluate(() => {
    const w = window as unknown as { __live: Map<Element, string[]> };
    return [...w.__live.entries()].filter(([, texts]) => texts.filter((t) => t).length > 1).map(([el, texts]) => `${el.getAttribute("data-testid") ?? el.tagName}: ${texts.join(" | ")}`);
  });
  expect(changed.length, changed.join("\n")).toBe(1);
  expect(changed[0]).toMatch(/^scan-announce: .*Report ready\. Agent-readiness score/);
});

test("requirement 10 (D-60 amended): without JavaScript the progress page reloads every 12 s and has a working 'Check again' link", async ({ browser }) => {
  const ctx = await browser.newContext({ javaScriptEnabled: false, baseURL: "http://127.0.0.1:7901" });
  const page = await ctx.newPage();
  await page.goto("/");
  await page.getByLabel("Website address").fill(site("slowshop.test"));
  await page.getByRole("button", { name: "Scan my site" }).click();
  await expect(page).toHaveURL(/\/scans\/[A-Za-z0-9_-]{16}$/);
  const url = page.url();
  await expect(page.getByTestId("scan-progress")).toBeVisible();
  await expect(page.locator('meta[http-equiv="refresh"]')).toHaveAttribute("content", "12");
  const again = page.getByTestId("check-again");
  await expect(again).toBeVisible();
  await expect(again).toHaveText("Check again");
  expect((await again.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await again.click();
  await expect(page).toHaveURL(url);
  // the meta refresh (or the link) brings the report without any script
  await expect(page.getByTestId("scan-status")).toHaveAttribute("data-status", "done", { timeout: 60_000 });
  await ctx.close();
});

test("requirement 7: the progress page is 760 px wide at most (Progress.dc.html); axe clean at 320, 700 and 1280 on progress and report", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await startScan(page, site("slowshop.test"));
  await expect(page.getByTestId("scan-progress")).toBeVisible();
  expect((await page.getByRole("main").boundingBox())!.width).toBeLessThanOrEqual(760);
  await axeClean(page, "progress at 1280");
  await expect(page.getByTestId("scan-status")).toHaveAttribute("data-status", "done");
  for (const width of [320, 700, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await axeClean(page, `report at ${width}`);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `${width} px`).toBeLessThanOrEqual(0);
  }
});
