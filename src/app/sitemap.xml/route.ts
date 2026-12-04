import { sitemapXml } from "@/lib/dogfood";
import { BASE_PATH } from "@/lib/base-path";
import { loadExample } from "@/server/example";
import { publicOrigin } from "@/server/public-origin";

export const dynamic = "force-dynamic";

/** /sitemap.xml (PRD-06 requirement 3): the home page, and the example report when one is saved. */
export async function GET(req: Request) {
  const ex = await loadExample();
  return new Response(sitemapXml(publicOrigin(req.url), BASE_PATH, ex ? { fetchedAt: ex.fetchedAt } : null), {
    headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "no-cache" },
  });
}
