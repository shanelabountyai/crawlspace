// PRD-03 requirement 5 (owner decision 5, D-132): the consent box on the PDF gate is unticked, and only there when HubSpot is on.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PdfGate } from "@/app/components/PdfGate";
import { PDF_CONSENT_LABEL } from "@/lib/report/words";

const html = (hubspot?: boolean) => renderToStaticMarkup(createElement(PdfGate, { id: "AAAAAAAAAAAAAAAA", hubspot }));

describe("PDF gate consent checkbox", () => {
  it("HubSpot on: one unticked checkbox named consent with value yes, inside its label, in the native form", () => {
    const out = html(true);
    const box = /<input[^>]*name="consent"[^>]*>/.exec(out)?.[0] ?? "";
    expect(box).toContain('type="checkbox"');
    expect(box).toContain('value="yes"');
    expect(box).toContain('id="pdf-consent"');
    expect(box).not.toMatch(/\bchecked\b/);
    expect(out).toMatch(/<label[^>]*for="pdf-consent"[^>]*>\s*<input[^>]*name="consent"/);
    expect(out).toContain(PDF_CONSENT_LABEL.replace("'", "&#x27;"));
    // inside the same <form> that posts without JavaScript
    const form = /<form[\s\S]*<\/form>/.exec(out)![0];
    expect(form).toContain('name="consent"');
    expect(form).toContain('name="email"');
  });

  it("HubSpot off (the default): no checkbox, because nothing would be sent", () => {
    for (const out of [html(false), html(undefined)]) {
      expect(out).not.toContain('name="consent"');
      expect(out).not.toContain("HubSpot");
      expect(out).toContain('name="email"');
    }
  });

  it("the label says the truth for both answers: optional, and the PDF downloads either way", () => {
    expect(PDF_CONSENT_LABEL).toMatch(/Optional/);
    expect(PDF_CONSENT_LABEL).toMatch(/either way/);
  });
});
