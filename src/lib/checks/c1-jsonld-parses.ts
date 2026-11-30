import { jsonLdBlocks } from "../html";
import type { CheckDefinition, Evidence } from "./types";

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export const c1JsonLdParses: CheckDefinition = {
  id: "C1",
  category: "C",
  title: "JSON-LD structured data parses",
  appliesTo: "all",
  run({ snapshot }) {
    let ok = 0;
    let bad = 0;
    let renderedOnly = 0;
    const evidence: Evidence[] = [];
    for (const p of snapshot.pages) {
      const blocks = jsonLdBlocks(p.rawHtml);
      for (const b of blocks) {
        if (b.ok) ok++;
        else {
          bad++;
          evidence.push({ url: p.url, line: b.line, selector: `script[type="application/ld+json"]:nth-of-type(${b.index + 1})`, detail: `JSON-LD does not parse: ${b.error}` });
        }
      }
      if (blocks.length === 0) {
        const r = jsonLdBlocks(p.renderedHtml).filter((b) => b.ok).length;
        if (r > 0) {
          renderedOnly += r;
          evidence.push({ url: p.url, detail: `${count(r, "JSON-LD block appears", "JSON-LD blocks appear")} only after JavaScript runs` });
        }
      }
    }
    if (ok + bad === 0) {
      if (renderedOnly > 0) return { status: "partial", evidence };
      return { status: "fail", evidence: [{ detail: "no JSON-LD found on any page" }] };
    }
    if (bad === 0 && renderedOnly === 0) {
      return { status: "pass", evidence: [{ detail: `${count(ok, "JSON-LD block reads", "JSON-LD blocks read")} cleanly in the page as the server sends it`, technical: "parsed from the raw HTML" }] };
    }
    if (ok === 0 && renderedOnly === 0) return { status: "fail", evidence };
    return { status: "partial", evidence: [{ detail: `${count(ok, "block reads", "blocks read")} cleanly, ${bad} ${bad === 1 ? "does" : "do"} not`, summary: true }, ...evidence] };
  },
};
