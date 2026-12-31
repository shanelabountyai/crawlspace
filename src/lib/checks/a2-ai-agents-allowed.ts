import { pathOf } from "../html";
import { isAllowed, parseRobots } from "../robots";
import { scannedPages, type CheckDefinition, type Evidence } from "./types";

export const a2AiAgentsAllowed: CheckDefinition = {
  id: "A2",
  category: "A",
  title: "AI user agents are allowed by robots.txt",
  appliesTo: "all",
  run(ctx) {
    const { snapshot } = ctx;
    const agents = ctx.agents.filter((a) => !a.informational);
    const informational = ctx.agents.filter((a) => a.informational);
    if (agents.length === 0) {
      return { status: "not-applicable", evidence: [{ detail: "Crawlspace has no verified list of AI agents to test yet", technical: "the agent list is empty until each entry is verified against the vendor's documentation" }] };
    }
    const r = snapshot.robots;
    if (!r || r.status === 404 || (r.status >= 400 && r.status < 500)) {
      return { status: "pass", evidence: [{ url: r?.url, detail: "no robots.txt: all agents are allowed by default" }] };
    }
    if (r.status !== 200 || r.body === null) {
      return { status: "partial", evidence: [{ url: r.url, detail: `robots.txt returned ${r.status}: some agents treat this as 'disallow all'` }] };
    }
    const groups = parseRobots(r.body);
    const paths = ["/", ...scannedPages(ctx).map((p) => pathOf(p.url)), ...ctx.actionPages.map((p) => pathOf(p.url))];
    const unique = [...new Set(paths)];
    const firstBlock = (token: string) => unique.map((p) => ({ p, v: isAllowed(groups, token, p) })).find((x) => !x.v.allowed);
    const evidence: Evidence[] = [];
    let blocked = 0;
    for (const a of agents) {
      const hit = firstBlock(a.token);
      if (hit) {
        blocked++;
        evidence.push({ url: r.url, line: hit.v.rule?.line, detail: `${a.token} is blocked from ${hit.p} (rule "Disallow: ${hit.v.rule?.path}")` });
      }
    }
    // For information only (D-235): `summary` keeps this line out of the fix list, and it never touches the status.
    const alsoBlocked = informational.filter((a) => firstBlock(a.token)).map((a) => a.token);
    const note: Evidence[] = alsoBlocked.length
      ? [{ url: r.url, detail: `for information, not scored: robots.txt also blocks ${alsoBlocked.join(", ")}, which operators use for AI training or other uses of your content`, passed: true, summary: true }]
      : [];
    if (blocked === 0) {
      const kind = informational.length ? "AI search and assistant agent" : "AI agent";
      return { status: "pass", evidence: [{ url: r.url, detail: `${agents.length === 1 ? `the 1 listed ${kind}` : `all ${agents.length} listed ${kind}s`} may fetch the home, key and action pages` }, ...note] };
    }
    return { status: blocked === agents.length ? "fail" : "partial", evidence: [...evidence, ...note] };
  },
};
