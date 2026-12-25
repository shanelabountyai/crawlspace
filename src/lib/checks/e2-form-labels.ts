import { parse, type Doc } from "../html";
import type { CheckDefinition, Evidence } from "./types";

export const FIELDS = 'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="image"]):not([type="reset"]), select, textarea';

/** A field has a label if it has an aria label, a `<label for>` or a `<label>` around it. Shared with E6. */
export function isLabelled($: Doc, el: Parameters<Doc>[0]): boolean {
  const $el = $(el);
  const id = $el.attr("id");
  return (
    ($el.attr("aria-label") ?? "").trim() !== "" ||
    ($el.attr("aria-labelledby") ?? "").trim() !== "" ||
    (id !== undefined && $(`label[for="${id}"]`).length > 0) ||
    $el.closest("label").length > 0
  );
}

export const e2FormLabels: CheckDefinition = {
  id: "E2",
  category: "E",
  title: "Form fields have labels",
  appliesTo: "all",
  needsRendered: true,
  run({ snapshot }) {
    let total = 0;
    let labelled = 0;
    const evidence: Evidence[] = [];
    for (const p of snapshot.pages) {
      const $ = parse(p.renderedHtml);
      $(FIELDS).each((_, el) => {
        const $el = $(el);
        total++;
        const id = $el.attr("id");
        if (isLabelled($, el)) labelled++;
        else {
          const name = $el.attr("name");
          evidence.push({ url: p.url, selector: `${el.tagName}${id ? "#" + id : name ? `[name="${name}"]` : ""}`, detail: "field has no label" });
        }
      });
    }
    if (total === 0) return { status: "not-applicable", evidence: [{ detail: "no form fields on scanned pages" }] };
    const ratio = labelled / total;
    evidence.unshift({ detail: `${labelled} of ${total} ${total === 1 ? "field" : "fields"} labelled`, summary: true });
    return { status: ratio === 1 ? "pass" : ratio >= 0.5 ? "partial" : "fail", evidence };
  },
};
