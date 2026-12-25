import { guardOperator } from "@/server/operator-auth";
import { scanErrorCode } from "@/lib/report/words";
import { getScanService } from "@/server/scan-service";
import { withBasePath } from "@/lib/base-path";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Rerun = a new scan of the same URL through the normal submit path (SSRF guard, queue limit); the old one is kept (D-40).
 * The signed-in operator is not counted against the visitors' hourly limits (PRD-03). */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  const denied = guardOperator(req);
  if (denied) return denied;
  const { id } = await ctx.params;
  const svc = await getScanService();
  const old = await svc.store.get(id);
  if (!old) return Response.json({ error: "no such scan" }, { status: 404 });
  // A scan that had the impostor check: the rerun re-classifies its stored answers and asks no engine (PRD-08 requirement 9)
  const record = await svc.store.impostorRecord(id);
  // Questionnaire answers describe the team, not the site: the rerun keeps them (PRD-09; null when the flag is off)
  const ownership = await svc.store.ownershipRecord(id);
  const r = await svc.submit(old.url, { operator: true, ...(record ? { impostor: { rerunOf: record } } : {}), ...(ownership ? { ownership } : {}) });
  const isJson = (req.headers.get("accept") ?? "").includes("application/json");
  if (!r.ok) return isJson ? Response.json({ error: r.error }, { status: r.status }) : new Response(null, { status: 303, headers: { location: withBasePath(`/operator?error=${scanErrorCode(r.status, r.error)}`) } });
  return isJson ? Response.json({ id: r.id, url: r.url }, { status: 201 }) : new Response(null, { status: 303, headers: { location: withBasePath(`/operator?rerun=${r.id}`) } });
}
