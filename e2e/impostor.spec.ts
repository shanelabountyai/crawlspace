import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { pdfText } from "../tests/helpers/pdf-text";

// PRD-08: the impostor check's opt-in and report section, on the invented brand Brindlewood (brindlewood.test) with
// the committed recorded answers (fixtures/impostor/brindlewood.recorded.json). No live engine is called (D-174).
const SITES = 7911;
const BRINDLEWOOD = `http://brindlewood.test:${SITES}/`;
const PASSWORD = "crawlspace-demo-operator";
const VERDICT_WORDS = /impostor|fake|scam/i;

async function scan(page: Page, url: string, tick: boolean) {
  await page.goto("/");
  await page.getByLabel("Website address").fill(url);
  if (tick) await page.getByTestId("impostor-optin").check();
  await page.getByRole("button", { name: "Scan my site" }).click();
  await expect(page).toHaveURL(/\/scans\/[A-Za-z0-9_-]{16}$/);
  await expect(page.getByTestId("scan-status")).toHaveAttribute("data-status", "done");
  return page.url().split("/").pop()!;
}

test("the opt-in is unticked by default and its two fields show only when ticked; unticked, the report has no section", async ({ page }) => {
  await page.goto("/");
  const box = page.getByTestId("impostor-optin");
  await expect(box).not.toBeChecked();
  await expect(page.getByLabel("Brand name (optional)")).toBeHidden();
  await box.check();
  await expect(page.getByLabel("Brand name (optional)")).toBeVisible();
  await expect(page.getByLabel("Your other domains (optional, up to 5)")).toBeVisible();
  await box.uncheck();
  await scan(page, BRINDLEWOOD, false);
  await expect(page.getByTestId("impostor")).toHaveCount(0);
});

test("ticked: the report shows how many cited sites are not on the list, the first with full evidence, no verdict words", async ({ page }) => {
  await scan(page, BRINDLEWOOD, true);
  const section = page.getByTestId("impostor");
  await expect(section).toHaveAttribute("data-status", "done");
  await expect(section.getByRole("heading", { level: 2 })).toHaveText("What AI assistants cite for Brindlewood");
  await expect(page.getByTestId("impostor-brand")).toContainText("Brand name used: Brindlewood (from your Organization structured data).");
  await expect(page.getByTestId("impostor-brand")).toContainText("Your list of domains: brindlewood.test.");
  await expect(page.getByTestId("impostor-asked")).toContainText("We asked Recorded answers (test fixture) 8 questions that customers ask");
  await expect(page.getByTestId("impostor-count")).toHaveAttribute("data-count", "2");
  await expect(page.getByTestId("impostor-count")).toHaveText("2 cited sites are not on your list of domains and their addresses resemble your brand or one of your domains.");
  const first = page.getByTestId("impostor-first");
  await expect(first).toHaveAttribute("data-host", "brindlewood-refunds.example");
  await expect(first).toContainText("brindlewood-refunds.example: a site not on your list of domains, cited as a source for Brindlewood.");
  for (const part of ["Recorded answers (test fixture)", "How do I get a refund from Brindlewood?", "https://brindlewood-refunds.example/start", "open a request on the refunds page", "UTC"]) {
    await expect(first, part).toContainText(part);
  }
  await expect(page.getByTestId("impostor-caveat")).toContainText("We did not visit these sites or check who owns them.");
  await expect(page.getByTestId("impostor-todo").locator("li")).toHaveCount(4);
  await expect(page.getByTestId("impostor-pdf-pointer")).toHaveText("Every listed site and the full log of questions and answers are in the PDF.");
  // requirement 11: the second host is only in the PDF
  await expect(section).not.toContainText("brindlewod.test");
  expect(await section.innerText()).not.toMatch(VERDICT_WORDS);
  // the score is the same section as ever; the check adds none (D-174 2a)
  await expect(page.getByTestId("overall-score")).toBeVisible();
  const axe = await new AxeBuilder({ page }).include('[data-testid="impostor"]').analyze();
  expect(axe.violations.map((v) => v.id)).toEqual([]);
});

test("the visitor's brand and extra domains are used; a bad domain list is refused before any scan", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Website address").fill(BRINDLEWOOD);
  await page.getByTestId("impostor-optin").check();
  await page.getByLabel("Your other domains (optional, up to 5)").fill("a.test b.test c.test d.test e.test f.test");
  await page.getByRole("button", { name: "Scan my site" }).click();
  await expect(page.locator("#scan-error")).toContainText(/enter up to 5 extra domains/i);
  await expect(page).not.toHaveURL(/\/scans\//);

  await page.getByLabel("Brand name (optional)").fill("Brindlewood");
  await page.getByLabel("Your other domains (optional, up to 5)").fill("brindlewood-refunds.example");
  await page.getByRole("button", { name: "Scan my site" }).click();
  await expect(page.getByTestId("scan-status")).toHaveAttribute("data-status", "done");
  await expect(page.getByTestId("impostor-brand")).toContainText("Brand name used: Brindlewood (as you entered it).");
  await expect(page.getByTestId("impostor-brand")).toContainText("Your list of domains: brindlewood.test, brindlewood-refunds.example.");
  // now owned, so one host is left, and it is the first one
  await expect(page.getByTestId("impostor-count")).toHaveAttribute("data-count", "1");
  await expect(page.getByTestId("impostor-first")).toHaveAttribute("data-host", "brindlewod.test");
});

test("without JavaScript the box and its fields work through the plain form post", async ({ browser }) => {
  const ctx = await browser.newContext({ javaScriptEnabled: false, baseURL: "http://127.0.0.1:7901" });
  const page = await ctx.newPage();
  await page.goto("/");
  await page.getByLabel("Website address").fill(BRINDLEWOOD);
  await page.getByTestId("impostor-optin").check();
  await expect(page.getByLabel("Brand name (optional)")).toBeVisible(); // shown by CSS, no script
  await page.getByRole("button", { name: "Scan my site" }).click();
  await expect(page).toHaveURL(/\/scans\/[A-Za-z0-9_-]{16}$/);
  for (let i = 0; i < 30 && (await page.getByTestId("scan-status").getAttribute("data-status")) !== "done"; i++) {
    await page.waitForTimeout(1000);
    await page.reload();
  }
  await expect(page.getByTestId("impostor-count")).toHaveAttribute("data-count", "2");
  await ctx.close();
});

test("the PDF holds every listed site and the full log; the operator's rerun reuses the stored answers", async ({ page }) => {
  const id = await scan(page, BRINDLEWOOD, true);
  await page.getByLabel("Work email").fill("demo-visitor@example.com");
  const dl = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download PDF" }).click();
  const pdf = pdfText(new Uint8Array(readFileSync((await (await dl).path())!)));
  for (const part of [
    "brindlewood-refunds.example: a site not on your list of domains, cited as a source for Brindlewood.",
    "brindlewod.test: a site not on your list of domains, cited as a source for Brindlewood.",
    "https://brindlewod.test/login",
    "Every question asked",
  ]) expect(pdf, part).toContain(part);
  expect(pdf).not.toMatch(VERDICT_WORDS);

  await page.goto("/operator");
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByTestId("operator")).toBeVisible();
  await page.getByTestId("operator-scans").locator(`tr[data-scan="${id}"]`).getByRole("button", { name: "Rerun" }).click();
  await page.getByTestId("rerun-notice").getByRole("link").click();
  await expect(page.getByTestId("scan-status")).toHaveAttribute("data-status", "done");
  expect(page.url()).not.toContain(id);
  await expect(page.getByTestId("impostor-asked")).toContainText("These are the answers stored with the original scan; the assistants were not asked again.");
  await expect(page.getByTestId("impostor-count")).toHaveAttribute("data-count", "2");
});
