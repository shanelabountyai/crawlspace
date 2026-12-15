import { expect, test } from "@playwright/test";

// PRD-09 with CRAWLSPACE_OWNERSHIP_ENABLED unset, as production runs today: the form offers no questionnaire, and a
// request that sends answers anyway gets the same report as before, with no ownership section or key.
// Not goodshop.test: e2e/phase4.spec.ts counts the operator page's goodshop rows, and this spec runs before it
const SITE = "http://crawlspace.test:7911/";

test("flag off: the home page offers no questionnaire, with and without JavaScript", async ({ page, browser }) => {
  await page.goto("/");
  await expect(page.getByTestId("ownership-opt")).toHaveCount(0);
  await expect(page.locator('input[name="ownership"], input[name^="own-"]')).toHaveCount(0);
  const ctx = await browser.newContext({ javaScriptEnabled: false, baseURL: "http://127.0.0.1:7901" });
  const nojs = await ctx.newPage();
  await nojs.goto("/");
  await expect(nojs.locator('input[name="ownership"], input[name^="own-"]')).toHaveCount(0);
  await ctx.close();
});

test("flag off: answers sent to the API are ignored; the report and its JSON have no ownership result", async ({ page, request }) => {
  const answers = { owner: 3, sponsor: 3, teams: 3, skills: 3, review: 3, release: 3, crawlers: 3, measure: 3, incident: 3, leadership: 3 };
  const res = await request.post("/api/scans", { data: { url: SITE, ownership: answers } });
  expect(res.status()).toBe(201);
  const { id } = (await res.json()) as { id: string };
  await page.goto(`/scans/${id}`);
  await expect(page.getByTestId("scan-status")).toHaveAttribute("data-status", "done");
  await expect(page.getByTestId("ownership")).toHaveCount(0);
  const view = (await (await request.get(`/api/scans/${id}`)).json()) as { report: Record<string, unknown> & { crawl: Record<string, unknown> } };
  expect(view.report).not.toHaveProperty("ownership");
  expect(view.report.crawl).not.toHaveProperty("ownership");
});
