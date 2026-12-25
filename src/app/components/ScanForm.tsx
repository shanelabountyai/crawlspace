"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { IMPOSTOR_FORM_TEXT, OWNERSHIP_FORM_TEXT, REPORT_TEXT } from "@/lib/report/words";
import { answerField, OWNERSHIP_QUESTIONS } from "@/lib/ownership";
import { IMPOSTOR_PROMPTS_PER_ENGINE } from "@/server/limits"; // numbers only, no server code
import { stopView } from "./present";
import { withBasePath } from "@/lib/base-path";

/**
 * Scan form (Form.dc.html, PhoneForm.dc.html). Posts natively without JS; with JS shows refusals in place.
 * `initialUrl` prefills the field where scanning the same site again is the next step (expired report, PRD-03).
 */
export function ScanForm({
  initialError,
  initialUrl,
  brandCheck = false,
  ownership = false,
}: {
  initialError?: string | null;
  initialUrl?: string;
  /** Offer the opt-in: only when an answer engine is configured (D-190). */ brandCheck?: boolean;
  /** Offer the ownership questionnaire (PRD-09): only with CRAWLSPACE_OWNERSHIP_ENABLED=1, off by default. */ ownership?: boolean;
}) {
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
    // The ownership questionnaire (PRD-09): only sent when its box is ticked; the server checks every answer
    const own = ownership && form.get("ownership") === "yes" ? { ownership: Object.fromEntries(OWNERSHIP_QUESTIONS.map((q) => [q.id, form.get(answerField(q.id))])) } : {};
    // Checked here first, so the visitor is told which questions are missing and taken to the first one (review MF-4)
    if ("ownership" in own) {
      const missing = OWNERSHIP_QUESTIONS.flatMap((q, i) => (form.get(answerField(q.id)) === null ? [i + 1] : []));
      if (missing.length) {
        setError(OWNERSHIP_FORM_TEXT.missing(missing));
        const first = OWNERSHIP_QUESTIONS[missing[0]! - 1]!;
        e.currentTarget.querySelector<HTMLInputElement>(`input[name="${answerField(first.id)}"]`)?.focus();
        return;
      }
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(withBasePath("/api/scans"), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url, ...extra, ...own }) });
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
  // An ownership error is not about the address field (review S2): the address is not marked invalid for it
  const ownErr = ownership && !!error && /ownership question/i.test(error);
  // Loaded with that error (the no-JS refusal reloads the page): the box comes back ticked, so the questions the
  // sentence names are on show and "or untick the box" is true (review 2026-12-24 C-1, D-227). Unticked otherwise.
  const ownReticked = ownership && !!initialError && /ownership question/i.test(initialError);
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
            aria-invalid={msg && !ownErr ? true : undefined}
            autoFocus={!!initialError && !ownErr}
            aria-describedby={msg && !ownErr ? "scan-error" : undefined}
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
      {/* PRD-09, behind CRAWLSPACE_OWNERSHIP_ENABLED (off by default). After the error, so an error about it sits right above it. Unticked by default; the questions show when the box is
          ticked, by CSS (:has), so the plain form post works without JavaScript. Nothing is preselected. */}
      {ownership ? (
        <fieldset className="own-opt" data-testid="ownership-opt">
          <legend className="sr-only">{OWNERSHIP_FORM_TEXT.legend}</legend>
          <label className="own-check" htmlFor="ownership">
            <input id="ownership" name="ownership" type="checkbox" value="yes" defaultChecked={ownReticked} aria-describedby="ownership-hint" data-testid="ownership-optin" />
            <span>{OWNERSHIP_FORM_TEXT.optIn}</span>
          </label>
          <p className="meta" id="ownership-hint">
            {OWNERSHIP_FORM_TEXT.optInHint}
          </p>
          <div className="own-fields">
            {OWNERSHIP_QUESTIONS.map((q, i) => (
              <fieldset key={q.id} className="own-q" data-testid={`own-q-${q.id}`}>
                <legend className="own-q-legend">
                  {i + 1}. {q.prompt}
                </legend>
                {q.options.map((o, j) => (
                  <label key={j} className="own-a">
                    {/* required is for assistive technology; the form is noValidate, so the browser never blocks the post (review 2026-12-24 E-1) */}
                    <input type="radio" name={answerField(q.id)} value={String(j)} required />
                    <span>{o.label}</span>
                  </label>
                ))}
              </fieldset>
            ))}
            {/* A second submit after question 10, so a phone visitor does not scroll back up past ten questions
                (Shane, 2026-12-24, D-229). Inside .own-fields: hidden with the questions while the box is unticked. */}
            <button type="submit" className="btn btn-primary btn-lg own-submit" aria-disabled={busy || undefined} data-testid="ownership-submit">
              {busy ? "Starting…" : OWNERSHIP_FORM_TEXT.submit}
            </button>
          </div>
        </fieldset>
      ) : null}
    </form>
  );
}
