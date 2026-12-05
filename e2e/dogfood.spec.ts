// PRD-06 dogfood: the files Crawlspace serves about itself, a scan of its own copy, and the example report.
// Scans crawlspace.test only: e2e/phase4.spec.ts counts the goodshop rows in the shared e2e database.
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { c1JsonLdParses } from "../src/lib/checks/c1-jsonld-parses";
import { c4Organization } from "../src/lib/checks/c4-organization";
import { d2OpenGraph } from "../src/lib/checks/d2-opengraph";

const SITES = 7911;

test("acceptance 1: /robots.txt, /sitemap.xml and /llms.txt answer 200 with the right type; robots names the sitemap", async ({ request }) => {
  const robots = await request.get("/robots.txt");
  expect(robots.status()).toBe(200);
  expect(robots.headers()["content-type"]).toMatch(/^text\/plain/);
  const r = await robots.text();
  expect(r).toMatch(/^User-agent: \*$/m);
  expect(r).toMatch(/^Allow: \/$/m);
  expect(r).toMatch(/^Sitemap: http:\/\/127\.0\.0\.1:7901\/sitemap\.xml$/m);
  for (const p of ["/api/", "/operator", "/scans/"]) expect(r).toContain(`Disallow: ${p}`);

  const sitemap = await request.get("/sitemap.xml");
  expect(sitemap.status()).toBe(200);
  expect(sitemap.headers()["content-type"]).toMatch(/^application\/xml/);
  const x = await sitemap.text();
  expect(x).toContain("<loc>http://127.0.0.1:7901/</loc>");
  expect(x).toContain("<loc>http://127.0.0.1:7901/example</loc>");

  const llms = await request.get("/llms.txt");
  expect(llms.status()).toBe(200);
  expect(llms.headers()["content-type"]).toMatch(/^text\/plain/);
  const l = await llms.text();
  expect(l.split("\n")[0]).toBe("# Crawlspace by Lab Intelligence");
  expect(l).toMatch(/\[Scan a site\]\(http:\/\/127\.0\.0\.1:7901\/\)/);
  expect(l).toMatch(/\[Example report\]\(http:\/\/127\.0\.0\.1:7901\/example\)/);
});

test("acceptance 2: scanning the app's own robots.txt and llms.txt (served by a fixture host) passes A1 and D1", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Website address").fill(`http://crawlspace.test:${SITES}/`);
  await page.getByRole("button", { name: "Scan my site" }).click();
  await expect(page).toHaveURL(/\/scans\/[A-Za-z0-9_-]{16}$/);
  await expect(page.getByTestId("scan-status")).toHaveAttribute("data-status", "done");
  await expect(page.locator('tr[data-check="A1"]')).toHaveAttribute("data-status", "pass");
  await expect(page.locator('tr[data-check="D1"]')).toHaveAttribute("data-status", "pass");
});

test("acceptance 3: the home page links to the example report, which opens with no email gate and says it is a saved example", async ({ page }) => {
  await page.goto("/");
  const link = page.getByTestId("example-link");
  await expect(link).toHaveText("See an example report");
  expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await link.click();
  await expect(page).toHaveURL(/\/example$/);
  await expect(page.getByTestId("example-report")).toBeVisible();
  await expect(page.getByTestId("example-banner")).toContainText("This is a saved example, not a live scan");
  await expect(page.getByTestId("overall-score")).toBeVisible();
  await expect(page.getByTestId("checks")).toBeVisible();
  // no email gate on screen (D-35): no PDF panel, no email field
  await expect(page.getByTestId("pdf-gate")).toHaveCount(0);
  await expect(page.getByLabel("Work email")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Download PDF" })).toHaveCount(0);
  // the request counts of a live scan are not claimed, at the top or at the bottom (review M2, D-165)
  await expect(page.getByTestId("crawl-summary")).toContainText("The saved scan kept");
  await expect(page.getByRole("region", { name: "Scan details" })).not.toContainText("page request");
  await expect(page.getByRole("region", { name: "Scan details" })).toContainText(/\d+ pages? saved/);
  // the heading itself says it is an example (screen-reader users jump to the h1, review S5)
  await expect(page.getByRole("heading", { level: 1 })).toContainText("(saved example)");
  await expect(page).toHaveTitle(/^Example report: /);
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    expect(r.violations.map((v) => `${v.id} (${v.impact})`), colorScheme).toEqual([]);
  }
  // the same page twice gives the same score (scored from the saved file, CS-01)
  const first = await page.locator(".overall-num").textContent();
  await page.reload();
  expect(await page.locator(".overall-num").textContent()).toBe(first);
  // a phone sees no sideways scroll
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test("D-170: the home page's own HTML passes C1, C4 and D2, and og:image answers with a PNG", async ({ request }) => {
  const html = await (await request.get("/")).text();
  const page = { url: "http://127.0.0.1:7901/", rawHtml: html, renderedHtml: html };
  const ctx = { snapshot: { pages: [page] }, home: page } as never;
  for (const check of [c1JsonLdParses, c4Organization, d2OpenGraph]) expect((check.run(ctx) as { status: string }).status, check.id).toBe("pass");
  expect(html).toContain('<meta property="og:url" content="http://127.0.0.1:7901/"');
  const img = await request.get("/og.png");
  expect(img.status()).toBe(200);
  expect(img.headers()["content-type"]).toBe("image/png");
});
