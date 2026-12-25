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
import { RecordedEngine } from "../src/lib/impostor";
import { brindlewoodRoutes, fixtureRoutes, SiteServer, testGuard } from "../tests/helpers/site-server";
import { llmsTxt, robotsTxt, sitemapXml } from "../src/lib/dogfood";

export const APP_PORT = Number(process.env.E2E_APP_PORT ?? 7901);
export const SITES_PORT = Number(process.env.E2E_SITES_PORT ?? 7911);
/** Test/demo-only operator password (not a secret: this harness only ever runs on 127.0.0.1 with a temp DB). */
export const DEMO_OPERATOR_PASSWORD = "crawlspace-demo-operator";

async function main() {
  const sites = await new SiteServer().start(SITES_PORT);
  const base = (host: string) => `http://${host}:${SITES_PORT}`;
  sites.site("goodshop.test", fixtureRoutes("good-shop", base("goodshop.test")));
  sites.site("walledshop.test", fixtureRoutes("walled-shop", base("walledshop.test")));
  // Two local service businesses (D-220): one done well, one with a CAPTCHA on an unlabelled request form
  sites.site("goodservice.test", fixtureRoutes("good-service", base("goodservice.test")));
  sites.site("poorservice.test", fixtureRoutes("poor-service", base("poorservice.test")));
  // An app served under /app/ on a host whose root answers 404 (PRD-07): scored with /app/ as its home page
  sites.site("subpathapp.test", { ...fixtureRoutes("subpath-app", base("subpathapp.test")), "/app": { status: 301, headers: { location: "/app/" } } });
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
    "/sitemap.xml": { type: "application/xml", body: sitemapXml(self, "", null) },
    "/": { body: "<html><head><title>Crawlspace</title></head><body><h1>Can AI agents shop, book or buy on your site?</h1></body></html>" },
  });
  // The impostor check's invented brand (PRD-08 requirement 12): one page, answered by the recorded panel below
  sites.site("brindlewood.test", brindlewoodRoutes());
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
    // The impostor check (PRD-08): committed recorded answers only, never a live engine (D-25, D-174). No cache, so
    // every spec's check reads the same recording; the caps themselves are tested in tests/server/.
    // E2E_NO_ANSWER_ENGINE=1 (set only by playwright.base-path.config.ts) injects no engine at all, the way production
    // runs (D-174), so the base-path suite can check the opt-in is hidden (D-190). An injected empty list never falls
    // back to the environment, so no key is read either way.
    impostorEngines: process.env.E2E_NO_ANSWER_ENGINE === "1" ? [] : [RecordedEngine.fromFixture("brindlewood.recorded.json")],
    impostorLimits: { perClientPerHour: 10_000, totalPerHour: 10_000, cacheMs: 0 },
    // The example report (PRD-06): always a fixture shop here, so the browser tests do not depend on a real site's
    // content; the saved scan in examples/ is used by production only. The page names whatever host it shows.
    exampleDir: join(process.cwd(), "fixtures", "sites", "walled-shop"),
  };
  (globalThis as Record<symbol, unknown>)[INJECT_KEY] = deps;
  process.env.DATABASE_FILE = join(mkdtempSync(join(tmpdir(), "cs-e2e-")), "e2e.db");
  // Operator page on with a known demo password; HubSpot always off here (D-36: never called live by tests or the demo).
  process.env.CRAWLSPACE_OPERATOR_PASSWORD = DEMO_OPERATOR_PASSWORD;
  delete process.env.CRAWLSPACE_HUBSPOT_ENABLED;
  // PRD-09: the flag is on only under playwright.ownership.config.ts, which also sets E2E_OWNERSHIP=1; a developer's
  // shell cannot turn it on for the default or base-path suites (review NICE 6)
  if (process.env.E2E_OWNERSHIP !== "1") delete process.env.CRAWLSPACE_OWNERSHIP_ENABLED;
  // The public origin for robots.txt, sitemap.xml and llms.txt (D-164): this harness's own address
  process.env.CRAWLSPACE_PUBLIC_ORIGIN = `http://127.0.0.1:${APP_PORT}`;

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
