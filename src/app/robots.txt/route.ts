import { robotsTxt } from "@/lib/dogfood";
import { BASE_PATH } from "@/lib/base-path";
import { publicOrigin } from "@/server/public-origin";

export const dynamic = "force-dynamic";

/** /robots.txt (PRD-06 requirement 3): crawling allowed, private paths out, the sitemap named. Text: src/lib/dogfood.ts. */
export function GET(req: Request) {
  return new Response(robotsTxt(publicOrigin(req.url), BASE_PATH), { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-cache" } });
}
