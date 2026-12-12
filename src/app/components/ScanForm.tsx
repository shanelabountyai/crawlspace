"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { IMPOSTOR_FORM_TEXT, REPORT_TEXT } from "@/lib/report/words";
import { IMPOSTOR_PROMPTS_PER_ENGINE } from "@/server/limits"; // numbers only, no server code
import { stopView } from "./present";
import { withBasePath } from "@/lib/base-path";

/**
 * Scan form (Form.dc.html, PhoneForm.dc.html). Posts natively without JS; with JS shows refusals in place.
 * `initialUrl` prefills the field where scanning the same site again is the next step (expired report, PRD-03).
 */
export function ScanForm({ initialError, initialUrl, brandCheck = false }: { initialError?: string | null; initialUrl?: string; /** Offer the opt-in: only when an answer engine is configured (D-190). */ brandCheck?: boolean }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(initialError ?? null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return; // aria-disabled, not disabled, so keyboard focus stays on the button (D-63)
    const form = new FormData(e.currentTarget);
    const url = String(form.get("url") ?? "");
    // The impostor opt-in (PRD-08): only sent when ticked, so an unticked form posts exactly what it did before
    const extra = form.get("impostor") === "yes" ? { impostor: true, brand: String(form.get("brand") ?? ""), domains: String(form.get("domains") ?? "") } : {};
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(withBasePath("/api/scans"), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url, ...extra }) });
      const data = (await res.json()) as { id?: string; error?: string };
      if (!res.ok || !data.id) {
        setError(data.error ?? `something went wrong (HTTP ${res.status})`);
        setBusy(false);
        return;
      }
      router.push(`/scans/${data.id}`);
    } catch {
      setError("could not reach the scanner");
      setBusy(false);
    }
  }

  // Plain words first; the guard's own reason behind "Details" (PRD-04 requirement 4, D-62)
  const msg = error ? stopView(error) : null;
  return (
    <form className="scan-form" method="post" action={withBasePath("/api/scans")} onSubmit={onSubmit} noValidate aria-describedby={msg ? "scan-error" : undefined}>
      <div className="field">
        <label htmlFor="url" className="field-label">
          Website address
        </label>
        <div className="field-row">
          <input
            id="url"
            className="input"
            name="url"
            type="text"
            inputMode="url"
            autoComplete="url"
            placeholder="yourstore.com"
            defaultValue={initialUrl}
            required
            spellCheck={false}
            aria-invalid={msg ? true : undefined}
            autoFocus={!!initialError}
            aria-describedby={msg ? "scan-error" : undefined}
          />
          <button type="submit" className="btn btn-primary btn-lg" aria-disabled={busy || undefined}>
            {busy ? "Starting…" : "Scan my site"}
          </button>
        </div>
      </div>
      {/* Unticked by default (D-174 3a). The two optional fields show when the box is ticked, by CSS (:has), so this works without JavaScript too.
          Not offered at all when no answer engine is configured: the box would only ever answer "not available" (D-190). */}
      {brandCheck ? (
      <fieldset className="impostor-opt" data-testid="impostor-opt">
        <legend className="sr-only">{IMPOSTOR_FORM_TEXT.optIn}</legend>
        <label className="impostor-check" htmlFor="impostor">
          <input id="impostor" name="impostor" type="checkbox" value="yes" defaultChecked={false} aria-describedby="impostor-hint" data-testid="impostor-optin" />
          <span>{IMPOSTOR_FORM_TEXT.optIn}</span>
        </label>
        <p className="meta" id="impostor-hint">
          {IMPOSTOR_FORM_TEXT.optInHint(IMPOSTOR_PROMPTS_PER_ENGINE)}
        </p>
        <div className="impostor-fields">
          <div className="field">
            <label htmlFor="brand" className="field-label">
              {IMPOSTOR_FORM_TEXT.brandLabel}
            </label>
            <input id="brand" className="input" name="brand" type="text" maxLength={100} autoComplete="organization" aria-describedby="brand-hint" />
            <p className="meta" id="brand-hint">
              {IMPOSTOR_FORM_TEXT.brandHint}
            </p>
          </div>
          <div className="field">
            <label htmlFor="domains" className="field-label">
              {IMPOSTOR_FORM_TEXT.domainsLabel}
            </label>
            <input id="domains" className="input" name="domains" type="text" spellCheck={false} aria-describedby="domains-hint" />
            <p className="meta" id="domains-hint">
              {IMPOSTOR_FORM_TEXT.domainsHint}
            </p>
          </div>
        </div>
      </fieldset>
      ) : null}
      {msg ? (
        <div className="callout bad form-error" id="scan-error">
          <span className="callout-glyph" aria-hidden="true">
            ✕
          </span>
          <div className="callout-body">
            {/* only the sentence is the alert; the toggle below it is not part of the live region */}
            <p role="alert">
              {msg.lead && msg.tone === "stop" ? <strong>{msg.lead} </strong> : null}
              {msg.plain}
            </p>
            {msg.technical ? (
              <details className="tech">
                <summary>{REPORT_TEXT.details}</summary>
                <p>
                  <code>{msg.technical}</code>
                </p>
              </details>
            ) : null}
          </div>
        </div>
      ) : null}
    </form>
  );
}
