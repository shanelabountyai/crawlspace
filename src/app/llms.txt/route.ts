import { llmsTxt } from "@/lib/dogfood";
import { BASE_PATH } from "@/lib/base-path";
import { loadExample } from "@/server/example";
import { publicOrigin } from "@/server/public-origin";

export const dynamic = "force-dynamic";

/** /llms.txt (PRD-06 requirement 3; a proposed convention, D-04). Text: src/lib/dogfood.ts (proposal, Shane edits). */
export async function GET(req: Request) {
  const ex = await loadExample();
  return new Response(llmsTxt(publicOrigin(req.url), BASE_PATH, ex ? { host: ex.host } : null), {
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-cache" },
  });
}
