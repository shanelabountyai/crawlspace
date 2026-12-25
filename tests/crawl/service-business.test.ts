import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crawlSite, type CrawlResult } from "@/lib/crawl";
import { fixtureAgents } from "@/lib/fixtures";
import { scanSnapshot } from "@/lib/scan";
import { fixtureRoutes, SiteServer, testGuard } from "../helpers/site-server";

// D-224: for a local service business the crawler also reads the one page the home page links for requests.
describe("crawling a local service business", () => {
  let srv: SiteServer;
  let good: CrawlResult;
  let closed: CrawlResult;
  let plain: CrawlResult;

  beforeAll(async () => {
    srv = await new SiteServer().start();
    const at = (h: string) => `http://${h}:${srv.port}`;
    srv.site("good.test", fixtureRoutes("good-service", at("good.test")));
    srv.site("closed.test", { ...fixtureRoutes("good-service", at("closed.test")), "/robots.txt": { type: "text/plain", body: "User-agent: *\nDisallow: /request-service\n" } });
    srv.site("plain.test", { "/": { body: '<h1>Tax advice</h1><a href="/contact">Contact us</a>' }, "/contact": { body: "<h1>Contact</h1>" } });
    const scan = (h: string) => crawlSite(`${at(h)}/`, { guard: testGuard });
    [good, closed, plain] = await Promise.all([scan("good.test"), scan("closed.test"), scan("plain.test")]);
  }, 120_000);
  afterAll(() => srv.stop());

  const statuses = (r: CrawlResult) => Object.fromEntries(scanSnapshot(r.snapshot, { agents: fixtureAgents() }).checks.map((c) => [c.id, c.status]));
  const paths = (h: string) => srv.hits.filter((x) => x.host === h).map((x) => `${x.method} ${x.path}`);

  it("reads the request page with GET only and scores like its fixture", () => {
    expect(good.snapshot.pages.map((p) => [p.kind, new URL(p.url).pathname])).toEqual([["home", "/"], ["request", "/request-service"]]);
    expect(paths("good.test").every((p) => p.startsWith("GET "))).toBe(true);
    expect(statuses(good)).toMatchObject({ B3: "pass", C5: "pass", E5: "pass", E6: "pass", C2: "not-applicable", C3: "not-applicable", E1: "not-applicable" });
  });
  it("does not read it when robots.txt says no, and then does not judge the form", () => {
    expect(paths("closed.test")).not.toContain("GET /request-service");
    expect(closed.report.skipped.map((s) => s.reason)).toEqual(["robots.txt disallows CrawlspaceBot"]);
    expect(statuses(closed).E6).toBe("not-applicable");
  });
  it("other sites are crawled as before: the contact page is not requested", () => {
    expect(plain.snapshot.pages.map((p) => p.kind)).toEqual(["home"]);
    expect(paths("plain.test")).not.toContain("GET /contact");
  });
});
