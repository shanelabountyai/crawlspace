import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { OWNERSHIP_QUESTIONS } from "../src/lib/ownership";
import { pdfText } from "../tests/helpers/pdf-text";

// PRD-09 with CRAWLSPACE_OWNERSHIP_ENABLED=1, only under playwright.ownership.config.ts (`npm run e2e:ownership`).
// The default and base-path suites run with the flag unset, as production does.
const GOODSHOP = "http://goodshop.test:7911/";
// W4 of PRD-09 section 6: 17 of 30 → ownership 56.7
const W4 = [3, 2, 2, 1, 2, 2, 1, 2, 1, 1];

async function answer(page: Page, idx: number[]) {
  for (const [i, q] of OWNERSHIP_QUESTIONS.entries()) {
    await page.getByTestId(`own-q-${q.id}`).getByLabel(q.options[idx[i]!]!.label, { exact: true }).check();
  }
}

test("the box is unticked and the questions are hidden until it is ticked; ticked, every group has a legend and four options", async ({ page }) => {
  await page.goto("/");
  const box = page.getByTestId("ownership-optin");
  await expect(box).not.toBeChecked();
  await expect(page.getByTestId(`own-q-${OWNERSHIP_QUESTIONS[0]!.id}`)).toBeHidden();
  await box.check();
  for (const q of OWNERSHIP_QUESTIONS) {
    const group = page.getByRole("group", { name: new RegExp(q.prompt.slice(0, 40).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) });
    await expect(group).toBeVisible();
    await expect(group.getByRole("radio")).toHaveCount(4);
  }
  const axe = await new AxeBuilder({ page }).include('[data-testid="ownership-opt"]').withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(axe.violations).toEqual([]);
});

test("unticked: the scan and report are as without the flag (no section)", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Website address").fill(GOODSHOP);
  await page.getByRole("button", { name: "Scan my site" }).click();
  await expect(page.getByTestId("scan-status")).toHaveAttribute("data-status", "done");
  await expect(page.getByTestId("ownership")).toHaveCount(0);
});

test("ticked but incomplete: a fixed sentence and no scan", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Website address").fill(GOODSHOP);
  await page.getByTestId("ownership-optin").check();
  await page.getByRole("button", { name: "Scan my site" }).click();
  // named before anything is sent, right above the questions, and focus moves to question 1 (review MF-4)
  await expect(page.locator("#scan-error")).toContainText(/answer ownership questions 1, 2, 3, 4, 5, 6, 7, 8, 9 and 10/i);
  await expect(page.locator("#scan-error")).toBeInViewport();
  await expect(page.locator(`input[name="own-${OWNERSHIP_QUESTIONS[0]!.id}"]`).first()).toBeFocused();
  await expect(page).toHaveURL(/\/$/);
});

test("answered: the combined band shows free, the score is unchanged, the PDF behind the gate lists every answer", async ({ page, request }) => {
  // the same site unanswered, for the score
  const plain = await request.post("/api/scans", { data: { url: GOODSHOP } });
  const plainId = ((await plain.json()) as { id: string }).id;

  await page.goto("/");
  await page.getByLabel("Website address").fill(GOODSHOP);
  await page.getByTestId("ownership-optin").check();
  await answer(page, W4);
  await page.getByRole("button", { name: "Scan my site" }).click();
  await expect(page).toHaveURL(/\/scans\/[A-Za-z0-9_-]{16}$/);
  await expect(page.getByTestId("scan-status")).toHaveAttribute("data-status", "done");
  const id = page.url().split("/").pop()!;

  const section = page.getByTestId("ownership");
  await expect(section).toBeVisible();
  await expect(page.getByTestId("ownership-score")).toContainText("56.7 / 100");
  await expect(section).toContainText("60%");
  await expect(section).toContainText("40%");
  for (const q of OWNERSHIP_QUESTIONS) await expect(section).not.toContainText(q.prompt);
  const axe = await new AxeBuilder({ page }).include('[data-testid="ownership"]').withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(axe.violations).toEqual([]);

  const view = (await (await request.get(`/api/scans/${id}`)).json()) as { report: { overall: number; scorecard: unknown; ownership: { combined: { score: number } | null; ownership: { score: number } } } };
  const plainView = (await (await request.get(`/api/scans/${plainId}`)).json()) as { report: { overall: number; scorecard: { checks: unknown } } };
  expect(view.report.overall).toBe(plainView.report.overall);
  expect(view.report.ownership.ownership.score).toBe(56.7);
  expect(JSON.stringify(view)).not.toContain('"answers"');
  // 60/40 of what the page shows
  const tech = view.report.overall;
  const expected = Math.floor((2 * (60 * 567 + 40 * Math.round(tech * 10)) + 100) / 200) / 10;
  expect(view.report.ownership.combined!.score).toBe(expected);
  await expect(page.getByTestId("ownership-band")).toContainText(String(expected));

  // the gate says the PDF lists the answers, and it does
  await expect(page.getByTestId("pdf-gate")).toContainText("each of your ownership answers");
  await page.getByLabel("Work email").fill("reviewer@example.com");
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download PDF" }).click()]);
  const text = await pdfText(readFileSync((await download.path())!));
  expect(text).toContain("Who owns agent readiness");
  for (const q of OWNERSHIP_QUESTIONS) expect(text).toContain(q.prompt.slice(0, 30));
});

test("without JavaScript: the box shows the questions by CSS and a complete form post makes an answered scan", async ({ browser }) => {
  const ctx = await browser.newContext({ javaScriptEnabled: false, baseURL: "http://127.0.0.1:7901" });
  const page = await ctx.newPage();
  await page.goto("/");
  await page.getByLabel("Website address").fill(GOODSHOP);
  await page.getByTestId("ownership-optin").check();
  await answer(page, W4);
  await page.getByRole("button", { name: "Scan my site" }).click();
  await expect(page).toHaveURL(/\/scans\/[A-Za-z0-9_-]{16}$/);
  await expect(page.getByTestId("scan-status")).toHaveAttribute("data-status", "done", { timeout: 90_000 });
  await expect(page.getByTestId("ownership-score")).toContainText("56.7 / 100");
  await ctx.close();
});

// Independent review 2026-12-24, C-1 (D-227): the refusal reloads the home page; the box is ticked again so the
// questions the sentence names are on show.
test("without JavaScript, ticked but incomplete: the error page shows the box ticked and the questions", async ({ browser }) => {
  const ctx = await browser.newContext({ javaScriptEnabled: false, baseURL: "http://127.0.0.1:7901" });
  const page = await ctx.newPage();
  await page.goto("/");
  await page.getByLabel("Website address").fill(GOODSHOP);
  await page.getByTestId("ownership-optin").check();
  await page.getByRole("button", { name: "Scan my site" }).click();
  await expect(page).toHaveURL(/\/\?error=scan-ownership#url$/);
  await expect(page.locator("#scan-error")).toContainText("Answer every ownership question, or untick the box");
  await expect(page.getByTestId("ownership-optin")).toBeChecked();
  await expect(page.getByTestId(`own-q-${OWNERSHIP_QUESTIONS[0]!.id}`)).toBeVisible();
  await ctx.close();
});

// Shane, 2026-12-24 (D-229): a second submit button after question 10, so nobody scrolls back up past ten questions.
test("the second submit button shows only with the questions and submits the same form", async ({ page }) => {
  await page.goto("/");
  const second = page.getByTestId("ownership-submit");
  await expect(second).toBeHidden();
  await page.getByLabel("Website address").fill(GOODSHOP);
  await page.getByTestId("ownership-optin").check();
  await expect(second).toBeVisible();
  await expect(second).toHaveAccessibleName("Scan with my answers");
  await answer(page, W4);
  await second.click();
  await expect(page).toHaveURL(/\/scans\/[A-Za-z0-9_-]{16}$/);
  await expect(page.getByTestId("scan-status")).toHaveAttribute("data-status", "done");
  await expect(page.getByTestId("ownership")).toBeVisible();
});
