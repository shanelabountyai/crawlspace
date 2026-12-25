import { scanErrorCode } from "@/lib/report/words";
import { getScanService } from "@/server/scan-service";
import { impostorRequestFrom } from "@/server/impostor-service";
import { answerField, OWNERSHIP_QUESTIONS } from "@/lib/ownership";
import { ownershipEnabled, ownershipRequestFrom } from "@/server/ownership";
import { clientKey, PUBLIC_MAX_BODY_BYTES, readSmallBody } from "@/server/operator-auth";
import { withBasePath } from "@/lib/base-path";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Start a scan. JSON `{ "url": "…" }` → 201 `{ id, url }` (errors as JSON, unchanged); a plain form post (no JS) → 303 to
 * the report page, or back to the form with an error code (D-61).
 */
export async function POST(req: Request): Promise<Response> {
  const isJson = (req.headers.get("content-type") ?? "").includes("application/json");
  let url: unknown;
  let fields: { impostor?: unknown; brand?: unknown; domains?: unknown } = {};
  // PRD-09: read only when CRAWLSPACE_OWNERSHIP_ENABLED=1; otherwise never looked at, so the request is what it was
  const ownershipOn = ownershipEnabled();
  let own: { ownership?: unknown; answers?: unknown } = {};
  try {
    // At most PUBLIC_MAX_BODY_BYTES is read; a larger body is refused unparsed (review 2026-11-20, SEC-5)
    const bytes = await readSmallBody(req, PUBLIC_MAX_BODY_BYTES);
    if (!bytes) throw new Error("body too large or unreadable");
    const body = new Response(bytes, { headers: { "content-type": req.headers.get("content-type") ?? "" } });
    if (isJson) {
      const json = (await body.json()) as { url?: unknown; impostor?: unknown; brand?: unknown; domains?: unknown } | null;
      url = json?.url;
      fields = { impostor: json?.impostor, brand: json?.brand, domains: json?.domains };
      if (ownershipOn) own = { ownership: (json as { ownership?: unknown } | null)?.ownership };
    } else {
      const form = await body.formData();
      url = form.get("url");
      fields = { impostor: form.get("impostor"), brand: form.get("brand"), domains: form.get("domains") };
      if (ownershipOn) own = { ownership: form.get("ownership"), answers: Object.fromEntries(OWNERSHIP_QUESTIONS.map((q) => [q.id, form.get(answerField(q.id))])) };
    }
  } catch {
    return Response.json({ error: "could not read the request" }, { status: 400 });
  }
  // The impostor check's opt-in (PRD-08): unticked, the brand and domain fields are ignored and the scan is as before
  const imp = impostorRequestFrom(fields);
  if (!imp.ok) {
    if (!isJson) return new Response(null, { status: 303, headers: { location: withBasePath(`/?error=${scanErrorCode(400, imp.error)}#url`) } });
    return Response.json({ error: imp.error }, { status: 400 });
  }
  const ownership = ownershipRequestFrom(ownershipOn, own);
  if (!ownership.ok) {
    if (!isJson) return new Response(null, { status: 303, headers: { location: withBasePath(`/?error=${scanErrorCode(400, ownership.error)}#url`) } });
    return Response.json({ error: ownership.error }, { status: 400 });
  }
  const svc = await getScanService();
  // Counted under the client address the trusted proxies report; one shared bucket until that is configured (D-78, PRD-03)
  const r = await svc.submit(url, { client: clientKey(req), ...(imp.request ? { impostor: imp.request } : {}), ...(ownership.record ? { ownership: ownership.record } : {}) });
  if (!r.ok) {
    if (!isJson) return new Response(null, { status: 303, headers: { location: withBasePath(`/?error=${scanErrorCode(r.status, r.error)}#url`) } });
    return Response.json({ error: r.error }, { status: r.status });
  }
  if (!isJson) return new Response(null, { status: 303, headers: { location: withBasePath(`/scans/${r.id}`) } });
  return Response.json({ id: r.id, url: r.url }, { status: 201 });
}
