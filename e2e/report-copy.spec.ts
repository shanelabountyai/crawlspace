import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// PRD-04: report and fix-list copy (review 2026-11-20, UX-1, UX-2, UX-4, UX-6, UX-8, UX-11, A11Y-6).
// Acceptance 3 (deep-link note) is in e2e/scan.spec.ts; the operator row of acceptance 5 is in e2e/phase4.spec.ts.
const SITES = 7911;
const site = (host: string, path = "/") => `http://${host}:${SITES}${path}`;

async function scan(page: Page, url: string, status: "done" | "failed") {
  await page.goto("/");
  await page.getByLabel("Website address").fill(url);
  await page.getByRole("button", { name: "Scan my site" }).click();
  await expect(page).toHaveURL(/\/scans\/[A-Za-z0-9_-]{16}$/);
  await expect(page.getByTestId("scan-status")).toHaveAttribute("data-status", status);
}

test("acceptance 4 and 6: no jargon in the visitor's report; the host is in the heading; dropped suggestions are a plain line in the crawl summary", async ({ page }) => {
  await scan(page, site("walledshop.test"), "done");
  const text = (await page.locator("main").innerText()) + " " + ((await page.locator("main").textContent()) ?? "");
  for (const banned of ["ENOTFOUND", "rules/agents.json", "rubric v1", "rubric v", "(s)", "Found:", "(partly passing)"]) expect(text, banned).not.toContain(banned);
  // visible text (toggles closed) has no selectors or developer terms; they are one press away
  const visible = await page.locator("main").innerText();
  for (const hidden of ["TTFB", "raw HTML", 'input[type="password"]']) expect(visible, hidden).not.toContain(hidden);

  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Agent-readiness score for walledshop.test:${SITES}`);

  const dropped = page.getByTestId("fix-dropped");
  await expect(dropped).toHaveText("3 AI suggestions were dropped because they did not pass validation against this scan (for example, they cited a check or page that is not in it).");
  await expect(page.locator('section[aria-labelledby="fixes-h"]').getByTestId("fix-dropped")).toHaveCount(0);
  await expect(page.locator('section[aria-labelledby="crawl-h"]').getByTestId("fix-dropped")).toHaveCount(1);
  await expect(page.locator(".callout").filter({ hasText: "AI suggestions" })).toHaveCount(0);
  await expect(page.getByTestId("crawl-summary")).toContainText(/\d+ page requests? and \d+ script requests?, all GET/);
  await expect(page.getByTestId("deep-link-note")).toHaveCount(0);
});

test("requirement 4: 'Details' opens the technical evidence without JavaScript, and the open page passes axe", async ({ browser }) => {
  const ctx = await browser.newContext({ javaScriptEnabled: false, baseURL: "http://127.0.0.1:7901" });
  const page = await ctx.newPage();
  await page.goto("/");
  await page.getByLabel("Website address").fill(site("walledshop.test"));
  await page.getByRole("button", { name: "Scan my site" }).click();
  await expect(page.getByTestId("scan-status")).toHaveAttribute("data-status", "done"); // the progress page reloads itself (D-60)
  const row = page.locator('tr[data-check="F1"]');
  const toggle = row.locator("details.tech > summary");
  await expect(toggle).toHaveText("Details for F1, item 1");
  expect(await toggle.evaluate((el) => getComputedStyle(el, "::before").content)).toBe('"▸"');
  const tech = row.locator("details.tech > span");
  await expect(tech).toBeHidden();
  await expect(row).toContainText(/slowest page took \d+ ms to start answering/);
  await toggle.click();
  await expect(tech).toBeVisible();
  expect(await toggle.evaluate((el) => getComputedStyle(el, "::before").content)).toBe('"▾"');
  await expect(tech).toContainText("time to first byte (TTFB)");
  const box = await toggle.boundingBox();
  expect(box!.height).toBeGreaterThanOrEqual(44);
  await ctx.close();
});

test("acceptance 8: axe finds nothing on the report with every Details toggle open, light and dark", async ({ page }) => {
  await scan(page, site("walledshop.test"), "done");
  await page.locator("details.tech").evaluateAll((els) => els.forEach((e) => ((e as HTMLDetailsElement).open = true)));
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    expect(r.violations.map((v) => `${v.id}: ${v.nodes.length}`), scheme).toEqual([]);
  }
  // keyboard: a toggle takes focus and opens with Enter
  await page.reload();
  const first = page.locator("details.tech > summary").first();
  await first.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("details.tech").first()).toHaveAttribute("open", "");
});

test("requirement 6: at 100/100 the heading is 'Nothing to fix', not 'Fix these first'", async ({ page }) => {
  await scan(page, site("goodshop.test"), "done");
  const h2s = await page.locator("main h2").allTextContents();
  expect(h2s).toContain("Nothing to fix");
  expect(h2s).not.toContain("Fix these first");
  await expect(page.getByTestId("no-fixes")).toHaveText("✓Every applicable check passed.");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(`for goodshop.test:${SITES}`);
});

test("acceptance 5: each robots.txt case has its own title and plain sentence; the stored reason is behind Details; the form is prefilled", async ({ page }) => {
  const cases = [
    ["closed.test", "robots-all", "This site asks crawlers not to read it", "robots.txt disallows CrawlspaceBot from /; not scanning."],
    ["botonly.test", "robots-bot", "This site's robots.txt blocks CrawlspaceBot", "robots.txt disallows CrawlspaceBot by name from /; not scanning."],
    ["robots503.test", "robots-error", "This site's robots.txt could not be loaded", "robots.txt returned 503; treating as disallow-all and not scanning."],
  ] as const;
  const titles = new Set<string>();
  for (const [host, kind, title, reason] of cases) {
    await scan(page, site(host), "failed");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
    titles.add(title);
    const box = page.getByTestId("scan-error");
    await expect(box).toHaveAttribute("data-kind", kind);
    await expect(box).toContainText("Finding:");
    await expect(box.locator("details.tech code")).toBeHidden();
    await box.locator("summary").click();
    await expect(box.locator("details.tech code")).toHaveText(reason);
    await expect(page.getByLabel("Website address")).toHaveValue(site(host));
  }
  expect(titles.size).toBe(3);
  // only the "every crawler" case says other agents are kept out
  await scan(page, site("botonly.test"), "failed");
  await expect(page.getByTestId("scan-error")).toContainText("We did not check what the file tells other crawlers or AI agents.");
  await expect(page.getByTestId("scan-error")).not.toContainText("are turned away too");
  await expect(page.getByTestId("scan-error").getByRole("alert").locator("details")).toHaveCount(0); // the toggle is outside the live region
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(r.violations.map((v) => v.id)).toEqual([]);
});

test("requirement 4: a refused address shows the plain sentence, with the guard's reason behind Details", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Website address").fill("http://10.0.0.1/");
  await page.getByRole("button", { name: "Scan my site" }).click();
  const err = page.locator(".form-error");
  await expect(err).toContainText("Not scanned. We only scan public websites, so we didn't connect to it.");
  await expect(err.locator("details.tech code")).toBeHidden();
  expect(await err.innerText()).not.toContain("loopback");
  await err.locator("summary").click();
  await expect(err.locator("details.tech code")).toHaveText("10.0.0.1 is a private, loopback, link-local or reserved address.");
});
