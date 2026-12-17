import type { AnswerEngine, EngineAnswer } from "@/lib/impostor";
import { injectedDeps } from "./crawl-options";
import { IMPOSTOR_ANSWER_TIMEOUT_MS } from "./limits";

/**
 * Live answer engines for the impostor check (PRD-08 requirement 4). Each is used only when its key is set
 * (D-174: on Shane's Mac only; no key on Render). Never called by tests, CI or cloud sessions (D-25).
 *
 * Only Perplexity is written (D-179). Its shape is from Perplexity's migration guide
 * (docs.perplexity.ai/docs/agent-api/migrate-from-sonar/how-to, read 2026-12-12 from a copy dated 2026-10-27): Sonar
 * chat completions "ended on September 27, 2026"; the Agent API is POST /v1/agent with `{ effort, input }`, the answer
 * in an `output[]` item of type "message" (`content[].type === "output_text"`, `.text`) and the sources in an
 * `output[]` item of type "search_results" (`results[].url`). Not verified against a live call.
 * Left out: OpenAI web search (its docs page could not be read from here) and Gemini grounding (its documented
 * sources are redirect links, `vertexaisearch.cloud.google.com/...`, which do not name the cited site).
 */
const PERPLEXITY_ENDPOINT = "https://api.perplexity.ai/v1/agent";

type PerplexityOutput = { type?: string; content?: { type?: string; text?: string }[]; results?: { url?: string }[] };

/** Pure: the answer text and cited URLs from a Perplexity Agent API response body (unit tested on a hand-written body). */
export function parsePerplexityResponse(body: unknown): EngineAnswer {
  const output = (body as { output?: PerplexityOutput[] } | null)?.output;
  if (!Array.isArray(output)) throw new Error("Perplexity response has no output");
  const text = output
    .filter((o) => o?.type === "message")
    .flatMap((o) => o.content ?? [])
    .filter((c) => c?.type === "output_text" && typeof c.text === "string")
    .map((c) => c.text!)
    .join("\n");
  const citations = output
    .filter((o) => o?.type === "search_results")
    .flatMap((o) => o.results ?? [])
    .map((r) => r?.url)
    .filter((u): u is string => typeof u === "string" && u.length > 0);
  if (!text && citations.length === 0) throw new Error("Perplexity response has no answer");
  return { text, citations };
}

export class PerplexityEngine implements AnswerEngine {
  readonly id = "perplexity";
  readonly name = "Perplexity";
  constructor(
    private readonly apiKey: string,
    private readonly timeoutMs = IMPOSTOR_ANSWER_TIMEOUT_MS,
  ) {}

  async answer(question: string): Promise<EngineAnswer> {
    const res = await fetch(PERPLEXITY_ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${this.apiKey}` },
      body: JSON.stringify({ effort: "fast", input: question }),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!res.ok) throw new Error(`Perplexity returned HTTP ${res.status}`);
    return parsePerplexityResponse(await res.json());
  }
}

/** The engines whose keys are set; empty means the check is not available (PRD-08 section 6). */
export function enginesFromEnv(env: NodeJS.ProcessEnv = process.env): AnswerEngine[] {
  const engines: AnswerEngine[] = [];
  const pplx = env.PERPLEXITY_API_KEY?.trim();
  if (pplx) engines.push(new PerplexityEngine(pplx));
  return engines;
}

/**
 * Whether a ticked box can ask anything: false with no engine key (production, D-174), and then the form does not
 * offer the box (review 2026-12-12, D-190). Here, not in scan-service, so pages that must not load the database (the
 * example, D-161) can read it.
 */
export function brandCheckAvailable(): boolean {
  return (injectedDeps()?.impostorEngines ?? enginesFromEnv()).length > 0;
}
