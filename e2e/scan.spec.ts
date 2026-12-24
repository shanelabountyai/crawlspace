import { expect, test } from "@playwright/test";

const SITES = 7911;
const site = (host: string) => `http://${host}:${SITES}/`;

async function startScan(page: import("@playwright/test").Page, url: string) {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Can AI agents shop, book or buy on your site?" })).toBeVisible();
  await page.getByLabel("Website address").fill(url);
  await page.getByRole("button", { name: "Scan my site" }).click();
  await expect(page).toHaveURL(/\/scans\/[A-Za-z0-9_-]{16}$/);
}

test("scans a good fixture shop end to end: crawl → score → report, nothing to fix", async ({ page }) => {
  await startScan(page, site("goodshop.test"));
  await expect(page.getByTestId("scan-status")).toHaveAttribute("data-status", "done");
  await expect(page.getByTestId("site-type")).toHaveText("Ecommerce");
  await expect(page.getByTestId("final-url")).toHaveText(site("goodshop.test"));
  const rows = page.getByTestId("checks").locator("tbody tr");
  await expect(rows).toHaveCount(22);
  for (const id of ["A1", "A4", "B1", "B2", "C1", "C2", "C4", "D1", "D2", "E1", "E2", "E3", "E4", "F2"]) {
    await expect(rows.and(page.locator(`[data-check="${id}"]`)), id).toHaveAttribute("data-status", "pass");
  }
  // real agent list is empty until verified (D-10), so A2 is N/A and does not count (CS-05)
  await expect(rows.and(page.locator('[data-check="A2"]'))).toHaveAttribute("data-status", "not-applicable");
  await expect(page.getByTestId("crawl-summary")).toContainText("all GET");
});

test("scans a walled fixture shop: failing checks get a validated fix list, invented AI suggestions are dropped", async ({ page }) => {
  await startScan(page, site("walledshop.test"));
  await expect(page.getByTestId("scan-status")).toHaveAttribute("data-status", "done");
  const overall = Number(await page.getByTestId("overall-score").locator(".overall-num").textContent());
  expect(overall).toBeGreaterThan(40);
  expect(overall).toBeLessThan(85);
  const rows = page.getByTestId("checks").locator("tbody tr");
  for (const [id, status] of [["A1", "partial"], ["A4", "partial"], ["B1", "partial"], ["E3", "fail"], ["D1", "fail"]] as const) {
    await expect(rows.and(page.locator(`[data-check="${id}"]`)), id).toHaveAttribute("data-status", status);
  }
  // CS-04 on the page: 3 of the recorded AI suggestions cited things not in the scan
  await expect(page.getByTestId("fix-dropped")).toContainText("3 AI suggestions were dropped");
  await expect(page.getByTestId("fix-source")).toContainText("AI-written where it passed validation");
  const fixes = page.getByTestId("fix-list").locator(":scope > li");
  await expect(fixes.first()).toHaveAttribute("data-check", "E3");
  await expect(fixes.first()).toHaveAttribute("data-source", "llm");
  const ids = await fixes.evaluateAll((els) => els.map((e) => e.getAttribute("data-check")));
  expect(ids).not.toContain("G1");
  const failing = await rows.evaluateAll((els) => els.filter((e) => ["fail", "partial"].includes(e.getAttribute("data-status") ?? "")).map((e) => e.getAttribute("data-check")));
  expect([...ids].sort()).toEqual([...failing].sort());
  await expect(page.getByTestId("fix-list")).not.toContainText("secret-sale");
});

test("scans local service businesses: the site type is named and the service checks are scored (D-200)", async ({ page }) => {
  for (const [host, status] of [["goodservice.test", ["pass", "pass", "pass", "pass"]], ["poorservice.test", ["fail", "fail", "partial", "fail"]]] as const) {
    await startScan(page, site(host));
    await expect(page.getByTestId("scan-status")).toHaveAttribute("data-status", "done");
    await expect(page.getByTestId("site-type")).toHaveText("Local service business");
    const rows = page.getByTestId("checks").locator("tbody tr");
    for (const [i, id] of ["B3", "C5", "E5", "E6"].entries()) await expect(rows.and(page.locator(`[data-check="${id}"]`)), `${host} ${id}`).toHaveAttribute("data-status", status[i]!);
  }
});

test("refuses private addresses before scanning (CS-03 through the UI)", async ({ page }) => {
  await page.goto("/");
  for (const [target, why] of [
    ["http://127.0.0.1:7901/", "127.0.0.1 is a private"],
    ["http://169.254.169.254/latest/meta-data/", "169.254.169.254 is a private"],
    ["file:///etc/passwd", "scheme file: is not allowed"],
  ]) {
    await page.getByLabel("Website address").fill(target!);
    await page.getByRole("button", { name: "Scan my site" }).click();
    // the refusal is shown in plain words with the guard's reason verbatim (design pass, D-51)
    await expect(page.locator(".form-error")).toContainText("Not scanned.");
    await expect(page.locator(".form-error")).toContainText(why!);
    await expect(page).toHaveURL(/\/$/);
  }
});

test("a robots-closed site shows why the scan stopped", async ({ page }) => {
  await startScan(page, site("closed.test"));
  await expect(page.getByTestId("scan-status")).toHaveAttribute("data-status", "failed");
  await expect(page.getByTestId("scan-error")).toContainText("robots.txt disallows CrawlspaceBot");
});

test("API: unknown scan ids are 404", async ({ request }) => {
  expect((await request.get("/api/scans/AAAAAAAAAAAAAAAA")).status()).toBe(404);
  expect((await request.get("/scans/nope")).status()).toBe(404);
});

test("design pass: unknown report links get the not-found screen; the report works at 390 px with no sideways scroll", async ({ page }) => {
  const res = await page.goto("/scans/AAAAAAAAAAAAAAAA");
  expect(res?.status()).toBe(404);
  await expect(page.getByTestId("not-found")).toContainText("We can't find that page");
  await expect(page.getByRole("link", { name: "Scan a site" })).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await startScan(page, site("walledshop.test"));
  await expect(page.getByTestId("scan-status")).toHaveAttribute("data-status", "done");
  await expect(page.getByTestId("readiness")).toHaveText(/^(Ready|Partly ready|Not ready)$/); // PRD-05 requirement 2: the glyph is an SVG now, not a text character
  await expect(page.getByTestId("readiness").locator("svg.status-glyph")).toHaveCount(1);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test("without JavaScript: a refused address comes back to the form in plain words, and the progress page reloads itself to the report (D-60, D-61)", async ({ browser }) => {
  const ctx = await browser.newContext({ javaScriptEnabled: false, baseURL: "http://127.0.0.1:7901" });
  const page = await ctx.newPage();
  await page.goto("/");
  await page.getByLabel("Website address").fill("http://127.0.0.1:7901/");
  await page.getByRole("button", { name: "Scan my site" }).click();
  await expect(page).toHaveURL(/\/\?error=scan-refused/);
  await expect(page.locator(".form-error")).toContainText("We only scan public websites");
  await page.goto("/");
  await page.getByLabel("Website address").fill(site("goodshop.test"));
  await page.getByRole("button", { name: "Scan my site" }).click();
  await expect(page).toHaveURL(/\/scans\/[A-Za-z0-9_-]{16}$/);
  await expect(page.getByTestId("scan-status")).toHaveAttribute("data-status", "done");
  // text in a link never reaches the page: only fixed sentences for known codes
  await page.goto(page.url() + "?pdf=" + encodeURIComponent("Your account is suspended. Call 555-0100"));
  await expect(page.getByTestId("pdf-error")).not.toContainText("555-0100");
  await ctx.close();
});

test("a robots-closed site is shown as a finding, not an error (D-62)", async ({ page }) => {
  await startScan(page, site("closed.test"));
  await expect(page.getByTestId("scan-status")).toHaveAttribute("data-status", "failed");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("This site asks crawlers not to read it");
  await expect(page.getByTestId("scan-error")).toContainText("Finding:");
});

// PRD-04 requirement 3 (acceptance 3; review 2026-11-20, UX-1): a pasted deep link is scored from the home page and the report says so.
test("a scan of /nope-404-page shows the deep-link note; a scan of / does not", async ({ page }) => {
  await startScan(page, `http://walledshop.test:${SITES}/nope-404-page?ref=1`);
  await expect(page.getByTestId("scan-status")).toHaveAttribute("data-status", "done");
  await expect(page.getByTestId("deep-link-note")).toHaveText(`iYou entered /nope-404-page?ref=1. Crawlspace scores a site from its home page, so this report is for http://walledshop.test:${SITES}/.`);
  await expect(page.getByTestId("final-url")).toHaveText(site("walledshop.test"));
  await startScan(page, site("walledshop.test"));
  await expect(page.getByTestId("scan-status")).toHaveAttribute("data-status", "done");
  await expect(page.getByTestId("deep-link-note")).toHaveCount(0);
});

test("a site served under /app/ on a host whose root answers 404 is scored from /app/, with the path-scope note (PRD-07)", async ({ page }) => {
  await startScan(page, `http://subpathapp.test:${SITES}/app`);
  await expect(page.getByTestId("scan-status")).toHaveAttribute("data-status", "done");
  await expect(page.getByTestId("path-scope-note")).toHaveText(`iThe root of subpathapp.test:${SITES} answered 404, so this report treats /app/ as the site's home page.`);
  await expect(page.getByTestId("deep-link-note")).toHaveCount(0);
  await expect(page.getByTestId("final-url")).toHaveText(`${site("subpathapp.test")}app/`);
  await expect(page.getByRole("heading", { level: 1 })).toContainText(`for subpathapp.test:${SITES}/app/`);
});
