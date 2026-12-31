// PRD-09: the questionnaire on the form and the band on the report, rendered to markup.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { OwnershipSection } from "@/app/components/OwnershipSection";
import { PdfGate } from "@/app/components/PdfGate";
import { ScanForm } from "@/app/components/ScanForm";
import { answerField, OWNERSHIP_QUESTIONS, OWNERSHIP_VERSION, summariseOwnership } from "@/lib/ownership";
import { OWNERSHIP_FORM_TEXT, OWNERSHIP_TEXT, PDF_CONSENT_LABEL, PDF_CONSENT_LABEL_OWNERSHIP, scanErrorCode, urlErrorText } from "@/lib/report/words";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => undefined, refresh: () => undefined }) }));

const rec = (i: number) => ({ version: OWNERSHIP_VERSION, answers: Object.fromEntries(OWNERSHIP_QUESTIONS.map((q) => [q.id, i])) });

describe("scan form", () => {
  it("flag off (no prop, the default): the form offers no questionnaire at all", () => {
    const html = renderToStaticMarkup(createElement(ScanForm, {}));
    expect(html).not.toContain('name="ownership"');
    expect(html).not.toContain("own-");
    expect(html).not.toContain(OWNERSHIP_FORM_TEXT.optIn);
    for (const q of OWNERSHIP_QUESTIONS) expect(html).not.toContain(q.prompt);
  });

  it("flag off: the markup is byte-identical to the form before PRD-09 (ownership={false} renders the same as no prop)", () => {
    expect(renderToStaticMarkup(createElement(ScanForm, { ownership: false }))).toBe(renderToStaticMarkup(createElement(ScanForm, {})));
  });

  it("flag on: an unticked box, then one labelled radio group per question with four options, nothing preselected", () => {
    const html = renderToStaticMarkup(createElement(ScanForm, { ownership: true }));
    expect(html).toMatch(/<input[^>]*id="ownership"[^>]*type="checkbox"[^>]*value="yes"/);
    expect(html).not.toMatch(/id="ownership"[^>]*checked/);
    for (const q of OWNERSHIP_QUESTIONS) {
      const radios = html.match(new RegExp(`name="${answerField(q.id)}"`, "g")) ?? [];
      expect(radios.length, q.id).toBe(4);
      expect(html).toContain(`<legend`); // each group is a fieldset with a legend
      for (const o of q.options) expect(html).toContain(o.label.replace(/'/g, "&#x27;"));
    }
    expect(html).not.toMatch(/type="radio"[^>]*checked/);
  });
});

describe("report section", () => {
  it("shows the combined band, both halves with their weights, the caveat and the PDF pointer", () => {
    const s = summariseOwnership(rec(2), 65.1); // 20 of 30 = 66.7; combined (6×667 + 4×651) / 10 = 660.6 → 66.1, developing
    const html = renderToStaticMarkup(createElement(OwnershipSection, { summary: s }));
    expect(s.combined).toEqual({ score: 66.1, band: "developing" });
    expect(html).toContain(OWNERSHIP_TEXT.heading);
    expect(html).toContain("Developing");
    expect(html).toContain("66.1");
    expect(html).toContain("66.7");
    expect(html).toContain("65.1");
    expect(html).toContain("60%");
    expect(html).toContain("40%");
    expect(html).toContain(OWNERSHIP_TEXT.caveat.replace(/'/g, "&#x27;"));
    expect(html).toContain(OWNERSHIP_TEXT.pdfPointer);
    // no per-question answer on the free page
    for (const q of OWNERSHIP_QUESTIONS) expect(html).not.toContain(q.prompt);
  });

  it("no technical score: no combined band, the reason, and the ownership score on its own", () => {
    const html = renderToStaticMarkup(createElement(OwnershipSection, { summary: summariseOwnership(rec(1), null) }));
    expect(html).toContain(OWNERSHIP_TEXT.noTechnical);
    expect(html).not.toContain(OWNERSHIP_TEXT.bandLabel + ":");
    expect(html).toContain("33.3");
  });
});

describe("the PDF gate promises the ownership pages only when there are some", () => {
  it("without answers: the sentence is exactly as before; with: one more sentence", () => {
    const before = renderToStaticMarkup(createElement(PdfGate, { id: "AAAAAAAAAAAAAAAA" }));
    expect(before).not.toContain(OWNERSHIP_TEXT.gateExtra);
    expect(before).toContain(
      "<p>The report above is free either way. Leave your email to download the full PDF, with every check and its evidence, ready to forward to your developer.</p>",
    );
    expect(renderToStaticMarkup(createElement(PdfGate, { id: "AAAAAAAAAAAAAAAA", ownership: false }))).toBe(before);
    expect(renderToStaticMarkup(createElement(PdfGate, { id: "AAAAAAAAAAAAAAAA", ownership: true }))).toContain(OWNERSHIP_TEXT.gateExtra);
  });
});

describe("review fixes (MF-1, MF-2, MF-4)", () => {
  it("MF-1: with HubSpot on, the consent box says the scores and answers go too, only when the report has answers", () => {
    const plain = renderToStaticMarkup(createElement(PdfGate, { id: "AAAAAAAAAAAAAAAA", hubspot: true }));
    expect(plain).toContain(PDF_CONSENT_LABEL.replace(/'/g, "&#x27;"));
    const own = renderToStaticMarkup(createElement(PdfGate, { id: "AAAAAAAAAAAAAAAA", hubspot: true, ownership: true }));
    expect(own).toContain(PDF_CONSENT_LABEL_OWNERSHIP.replace(/'/g, "&#x27;"));
    expect(PDF_CONSENT_LABEL_OWNERSHIP).toMatch(/scores and my ownership answers/);
  });
  it("MF-2: the hint does not claim the answers stay with the scan only, and says who can read them", () => {
    expect(OWNERSHIP_FORM_TEXT.optInHint).not.toMatch(/with this scan only/);
    expect(OWNERSHIP_FORM_TEXT.optInHint).toMatch(/anyone with the report's link/);
    expect(OWNERSHIP_FORM_TEXT.optInHint).toMatch(/HubSpot only if you also tick/);
  });
  it("MF-4: the missing-answers sentence names the questions and maps to the same no-JS code", () => {
    expect(OWNERSHIP_FORM_TEXT.missing([4])).toBe("answer ownership question 4, or untick the box to scan without them");
    expect(OWNERSHIP_FORM_TEXT.missing([4, 7, 9])).toBe("answer ownership questions 4, 7 and 9, or untick the box to scan without them");
  });
  it("an ownership error does not mark the address field invalid; flag off, an address error still does", () => {
    const own = renderToStaticMarkup(createElement(ScanForm, { ownership: true, initialError: OWNERSHIP_FORM_TEXT.incomplete }));
    expect(own).not.toMatch(/id="url"[^>]*aria-invalid/);
    const off = renderToStaticMarkup(createElement(ScanForm, { initialError: "enter a website address" }));
    expect(off).toMatch(/aria-invalid="true"/);
  });
});

describe("no-JS error code", () => {
  it("an incomplete questionnaire maps to its own fixed sentence", () => {
    expect(scanErrorCode(400, OWNERSHIP_FORM_TEXT.incomplete)).toBe("scan-ownership");
    expect(urlErrorText("scan-ownership")).toMatch(/ownership question/);
  });
});

describe("independent review 2026-12-24 (D-227)", () => {
  // C-1: without JavaScript the refusal reloads the home page. The sentence says "or untick the box", so the box must
  // be ticked and the questions on show; before the fix it came back unticked with the questions hidden.
  it("C-1: a page loaded with the ownership error has the box ticked, so the questions the error names are visible", () => {
    const html = renderToStaticMarkup(createElement(ScanForm, { ownership: true, initialError: urlErrorText("scan-ownership") }));
    expect(html).toMatch(/<input[^>]*id="ownership"[^>]*checked=""/);
    // any other error, or no error, leaves it unticked (D-200)
    expect(renderToStaticMarkup(createElement(ScanForm, { ownership: true, initialError: "enter a website address" }))).not.toMatch(/id="ownership"[^>]*checked/);
    expect(renderToStaticMarkup(createElement(ScanForm, { ownership: true }))).not.toMatch(/id="ownership"[^>]*checked/);
    // flag off: the same error text changes nothing
    expect(renderToStaticMarkup(createElement(ScanForm, { initialError: urlErrorText("scan-ownership") }))).not.toContain('name="ownership"');
  });

  // E-1: "answer all ten" was only in the hint; assistive technology was not told the groups are required
  it("E-1: every question's radios are marked required (the form keeps noValidate, so the browser never blocks the post)", () => {
    const html = renderToStaticMarkup(createElement(ScanForm, { ownership: true }));
    const radios = html.match(/<input[^>]*type="radio"[^>]*>/g) ?? [];
    expect(radios).toHaveLength(40);
    for (const r of radios) expect(r).toContain('required=""');
    expect(html).toMatch(/<form[^>]*novalidate=""/i);
  });
});

describe("Shane's decisions after the review (2026-12-24, D-229)", () => {
  it("a second submit button follows question 10, inside the block that shows only when the box is ticked; flag off there is one button", () => {
    const on = renderToStaticMarkup(createElement(ScanForm, { ownership: true }));
    expect(on.match(/<button[^>]*type="submit"/g)).toHaveLength(2);
    const last = OWNERSHIP_QUESTIONS[OWNERSHIP_QUESTIONS.length - 1]!;
    expect(on.indexOf('data-testid="ownership-submit"')).toBeGreaterThan(on.indexOf(last.prompt));
    expect(on.slice(on.indexOf('class="own-fields"'))).toContain('data-testid="ownership-submit"');
    expect(on).toContain(OWNERSHIP_FORM_TEXT.submit);
    const off = renderToStaticMarkup(createElement(ScanForm, {}));
    expect(off.match(/<button[^>]*type="submit"/g)).toHaveLength(1);
    expect(off).not.toContain("ownership-submit");
  });
});
