import { sitemapXml } from "@/lib/dogfood";
import { BASE_PATH } from "@/lib/base-path";
import { exampleOrNull } from "@/server/example";
import { publicOrigin } from "@/server/public-origin";

export const dynamic = "force-dynamic";

/**
 * /sitemap.xml (PRD-06 requirement 3): the home page, and the example report when one is saved. A sitemap needs absolute
 * URLs, so it answers 404 until CRAWLSPACE_PUBLIC_ORIGIN is set (D-164).
 */
export async function GET() {
  const origin = publicOrigin();
  if (!origin) return new Response("Not found", { status: 404, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-cache" } });
  const ex = await exampleOrNull();
  return new Response(sitemapXml(origin, BASE_PATH, ex ? { fetchedAt: ex.fetchedAt } : null), {
    headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "no-cache" },
  });
}
