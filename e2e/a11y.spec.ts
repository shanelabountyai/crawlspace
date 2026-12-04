import AxeBuilder from "@axe-core/playwright";
// Scans here use walledshop/closed only: e2e/phase4.spec.ts counts the goodshop rows in the shared e2e database.
import { expect, test, type Page } from "@playwright/test";

// Design pass (D-59): WCAG 2.1 AA checks with axe on every screen, light and dark, plus a keyboard-only pass.
const SITES = 7911;
const site = (host: string) => `http://${host}:${SITES}/`;
const PASSWORD = "crawlspace-demo-operator";
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

async function axe(page: Page, label: string) {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    const r = await new AxeBuilder({ page }).withTags(TAGS).analyze();
    const found = r.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
    console.log(`axe ${label} [${colorScheme}]: ${r.violations.length} violations, ${r.passes.length} rules passed`);
    expect(found, `${label} [${colorScheme}]`).toEqual([]);
  }
}

async function scan(page: Page, url: string, status: "done" | "failed") {
  await page.goto("/");
  await page.getByLabel("Website address").fill(url);
  await page.getByRole("button", { name: "Scan my site" }).click();
  await expect(page).toHaveURL(/\/scans\/[A-Za-z0-9_-]{16}$/);
  await expect(page.getByTestId("scan-status")).toHaveAttribute("data-status", status);
}

test("axe: scan form, its refusal, the report, the PDF gate error, a stopped scan and not-found", async ({ page }) => {
  await page.goto("/");
  await axe(page, "form");
  await page.getByLabel("Website address").fill("http://127.0.0.1:7901/");
  await page.getByRole("button", { name: "Scan my site" }).click();
  await expect(page.locator(".form-error")).toBeVisible();
  await axe(page, "form refusal");

  await scan(page, site("walledshop.test"), "done");
  await axe(page, "report");
  const id = page.url().split("/").pop()!;
  await page.goto(`/scans/${id}?pdf=pdf-email`);
  await expect(page.getByTestId("pdf-error")).toBeVisible();
  await axe(page, "report with PDF gate error");

  await scan(page, site("closed.test"), "failed");
  await axe(page, "scan stopped");

  await page.goto("/scans/AAAAAAAAAAAAAAAA");
  await axe(page, "not found");
});

test("axe: operator sign-in, wrong password and the signed-in page", async ({ page }) => {
  await page.goto("/operator");
  await axe(page, "operator sign-in");
  await page.getByLabel("Password").fill("wrong password!!");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.locator(".form-error")).toBeVisible();
  await axe(page, "operator wrong password");
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByTestId("operator")).toBeVisible();
  await axe(page, "operator");
});

test("keyboard only: skip link, then the form, then a scan starts with Enter; focus is visible", async ({ page }) => {
  await page.goto("/");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Website address")).toBeFocused();
  const outline = await page.getByLabel("Website address").evaluate((el) => getComputedStyle(el).outlineStyle);
  expect(outline).not.toBe("none");
  await page.keyboard.type(site("walledshop.test"));
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Scan my site" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/scans\/[A-Za-z0-9_-]{16}$/);
  await expect(page.getByTestId("scan-status")).toHaveAttribute("data-status", "done");
});

test("touch targets: every button, link-button and text field on the report and form is at least 44 px tall", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const small = async () =>
    page.locator("button, .btn, input:not([type=hidden]), .brand, .actions a").evaluateAll((els) =>
      els.filter((e) => (e as HTMLElement).offsetParent !== null && e.getBoundingClientRect().height < 44).map((e) => e.outerHTML.slice(0, 80)),
    );
  expect(await small()).toEqual([]);
  await scan(page, site("walledshop.test"), "done");
  expect(await small()).toEqual([]);
});

test("review fixes (D-60..D-63): the PDF field is a normal 48 px box inside its panel; the designed invalid-email state shows; the report is announced", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await scan(page, site("walledshop.test"), "done");
  await expect(page.getByTestId("scan-announce")).toContainText("Report ready. Agent-readiness score");
  await expect(page).toHaveTitle(/^Report ready: walledshop\.test:7911/);
  const input = page.getByLabel("Work email");
  const box = (await input.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect(box.height).toBeLessThanOrEqual(56);
  const panel = (await page.getByTestId("pdf-gate").boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(panel.x + panel.width);
  await input.fill("not-an-email");
  await page.getByRole("button", { name: "Download PDF" }).click();
  await expect(page.getByTestId("pdf-error")).toContainText("Check the address.");
  await expect(input).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByRole("button", { name: "Download PDF" })).toBeFocused();
});

test("the page always has a title while a scan result is on screen, including the moment progress turns into the report (D-75)", async ({ page }) => {
  // Records every moment at which a finished or stopped scan is shown and the document has no <title>.
  await page.addInitScript(() => {
    const w = window as unknown as { __untitled: string[] };
    w.__untitled = [];
    const look = () => {
      const status = document.querySelector('[data-testid="scan-status"]')?.getAttribute("data-status");
      if ((status === "done" || status === "failed") && document.querySelectorAll("title").length === 0) w.__untitled.push(status);
    };
    new MutationObserver(look).observe(document, { subtree: true, childList: true, attributes: true });
    const frame = () => {
      look();
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
  await scan(page, site("walledshop.test"), "done");
  expect(await page.title()).toMatch(/^Report ready: walledshop\.test/);
  await page.waitForTimeout(500); // longer than the gap that was seen (about 300 ms)
  expect(await page.evaluate(() => (window as unknown as { __untitled: string[] }).__untitled)).toEqual([]);
});

test("touch targets (PRD-05 requirement 1, A11Y-5): the operator's 'Latest leads' links are at least 44 px tall and named with the email and time", async ({ page, request }) => {
  await scan(page, site("walledshop.test"), "done");
  const id = page.url().split("/").pop()!;
  expect((await request.post(`/api/scans/${id}/pdf`, { form: { email: "a11y-lead@example.com" }, maxRedirects: 0 })).status()).toBeLessThan(400);
  await page.goto("/operator");
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  const links = page.getByTestId("operator-leads").locator("tbody a");
  expect(await links.count()).toBeGreaterThan(0);
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const small = await links.evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height < 44).map((e) => e.outerHTML.slice(0, 80)));
    expect(small, `${width} px`).toEqual([]);
  }
  const named = page.getByTestId("operator-leads").getByRole("link", { name: /, report for a11y-lead@example\.com, .+ UTC$/ });
  await expect(named.first()).toBeVisible();
});
