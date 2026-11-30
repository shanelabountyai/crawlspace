"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { REPORT_TEXT } from "@/lib/report/words";
import { stopView } from "./present";
import { withBasePath } from "@/lib/base-path";

/**
 * Scan form (Form.dc.html, PhoneForm.dc.html). Posts natively without JS; with JS shows refusals in place.
 * `initialUrl` prefills the field where scanning the same site again is the next step (expired report, PRD-03).
 */
export function ScanForm({ initialError, initialUrl }: { initialError?: string | null; initialUrl?: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(initialError ?? null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return; // aria-disabled, not disabled, so keyboard focus stays on the button (D-63)
    const url = String(new FormData(e.currentTarget).get("url") ?? "");
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(withBasePath("/api/scans"), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url }) });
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
