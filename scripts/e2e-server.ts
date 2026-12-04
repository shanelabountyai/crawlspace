/**
 * e2e harness (D-27, D-32): the production build of the app plus a local fixture-site server, in one process.
 * The app gets test crawl options in-process (`.test` hostnames → 127.0.0.1 only); nothing here is reachable
 * from env or HTTP. Run `npm run build` first. Used by playwright.config.ts and `npm run demo` (README demo script).
 */
import { createServer } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import next from "next";
import { RecordedModel } from "../src/lib/fixlist";
import { INJECT_KEY, type InjectedScanDeps } from "../src/server/crawl-options";
import { fixtureRoutes, SiteServer, testGuard } from "../tests/helpers/site-server";
import { existsSync } from "node:fs";
import { llmsTxt, robotsTxt } from "../src/lib/dogfood";
import { EXAMPLE_NAME } from "../src/server/example";

export const APP_PORT = Number(process.env.E2E_APP_PORT ?? 7901);
export const SITES_PORT = Number(process.env.E2E_SITES_PORT ?? 7911);
/** Test/demo-only operator password (not a secret: this harness only ever runs on 127.0.0.1 with a temp DB). */
export const DEMO_OPERATOR_PASSWORD = "crawlspace-demo-operator";

async function main() {
  const sites = await new SiteServer().start(SITES_PORT);
  const base = (host: string) => `http://${host}:${SITES_PORT}`;
  sites.site("goodshop.test", fixtureRoutes("good-shop", base("goodshop.test")));
  sites.site("walledshop.test", fixtureRoutes("walled-shop", base("walledshop.test")));
  // robots.txt cases for the stopped-scan wording (PRD-04 requirement 5): only CrawlspaceBot named; the file answers 503
  sites.site("botonly.test", { "/robots.txt": { type: "text/plain", body: "User-agent: CrawlspaceBot\nDisallow: /\n" }, "/": { body: "<h1>open to others</h1>" } });
  sites.site("robots503.test", { "/robots.txt": { status: 503, type: "text/plain", body: "busy" }, "/": { body: "<h1>home</h1>" } });
  // A plain site with nine linked pages: at one request a second its scan stays on the progress page for several
  // seconds, so the progress screen can be checked in a browser (PRD-05 requirements 7, 9, 10).
  const slowPages = Array.from({ length: 8 }, (_, i) => `/p${i + 1}`);
  sites.site("slowshop.test", {
    "/robots.txt": { type: "text/plain", body: "User-agent: *\nAllow: /\n" },
    "/": { body: `<html><head><title>Slow shop</title></head><body><h1>Slow shop</h1>${slowPages.map((p) => `<a href="${p}">${p}</a>`).join(" ")}</body></html>` },
    ...Object.fromEntries(slowPages.map((p) => [p, { body: `<html><head><title>${p}</title></head><body><h1>Page ${p}</h1><a href="/">home</a></body></html>` }])),
  });
  // A copy of Crawlspace's own robots.txt and llms.txt (src/lib/dogfood.ts) on a fixture host, so a scan of "itself"
  // can run without the SSRF guard letting the app scan 127.0.0.1 (PRD-06 acceptance 2).
  const self = base("crawlspace.test");
  sites.site("crawlspace.test", {
    "/robots.txt": { type: "text/plain", body: robotsTxt(self, "") },
    "/llms.txt": { type: "text/plain", body: llmsTxt(self, "", null) },
    "/sitemap.xml": { type: "application/xml", body: `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${self}/</loc></url></urlset>` },
    "/": { body: "<html><head><title>Crawlspace</title></head><body><h1>Can AI agents shop, book or buy on your site?</h1></body></html>" },
  });
  sites.site("closed.test", { "/robots.txt": { type: "text/plain", body: "User-agent: *\nDisallow: /\n" }, "/": { body: "<h1>closed</h1>" } });

  const deps: InjectedScanDeps = {
    crawl: { guard: testGuard },
    // A recorded reply with one invented check, one invented URL and one passing check named in prose.
    model: RecordedModel.fromFixture("walled-shop.invented.json", { origin: base("walledshop.test") }),
    // The specs and the demo start dozens of scans and PDF downloads from 127.0.0.1 within minutes and expect a new
    // scan each time, so the hourly limits are raised and same-URL reuse is off here (PRD-03). In process only: no
    // environment variable or request can do this in production. The limits themselves are tested in tests/server/.
    scanLimits: { perClientPerHour: 10_000, totalPerHour: 10_000, reuseWindowMs: 0 },
    pdfLimits: { perClientPerHour: 10_000, totalPerHour: 10_000 },
    // The example report (PRD-06): the saved scan in examples/ when it exists; until Shane commits one, a fixture
    // shop stands in so the route and the home link can be tested. The page names whatever host it shows.
    ...(existsSync(join(process.cwd(), "examples", EXAMPLE_NAME, "snapshot.json")) ? {} : { exampleDir: join(process.cwd(), "fixtures", "sites", "walled-shop") }),
  };
  (globalThis as Record<symbol, unknown>)[INJECT_KEY] = deps;
  process.env.DATABASE_FILE = join(mkdtempSync(join(tmpdir(), "cs-e2e-")), "e2e.db");
  // Operator page on with a known demo password; HubSpot always off here (D-36: never called live by tests or the demo).
  process.env.CRAWLSPACE_OPERATOR_PASSWORD = DEMO_OPERATOR_PASSWORD;
  delete process.env.CRAWLSPACE_HUBSPOT_ENABLED;

  const app = next({ dev: false, dir: process.cwd(), hostname: "127.0.0.1", port: APP_PORT });
  await app.prepare();
  const handle = app.getRequestHandler();
  createServer((req, res) => void handle(req, res)).listen(APP_PORT, "127.0.0.1", () => {
    console.log(`e2e app on http://127.0.0.1:${APP_PORT}, fixture sites on port ${SITES_PORT}`);
    console.log(`scan http://goodshop.test:${SITES_PORT}/ or http://walledshop.test:${SITES_PORT}/; operator page /operator, password: ${DEMO_OPERATOR_PASSWORD}`);
  });
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
