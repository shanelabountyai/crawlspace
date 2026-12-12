import { IMPOSTOR_ANSWER_MAX_CHARS, IMPOSTOR_CITATIONS_MAX, IMPOSTOR_PROMPTS_PER_ENGINE, EVIDENCE_DETAIL_MAX_CHARS } from "@/server/limits"; // numbers only
import { questionFor } from "./panel";
import type { AnswerEngine, Panel, StoredAnswer } from "./types";

/** Stored in place of an answer when the engine failed. The real error goes to the server log only (as SEC-9). */
export const NO_ANSWER = "the assistant did not answer";

function clip(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

/**
 * Ask every engine the panel's questions (PRD-08 requirements 3, 4 and 9). Engines are asked side by side, each one's
 * questions one after another. A failed question is stored with a fixed error and does not stop the others. What is
 * stored is bounded: answer text, citation count and each URL (D-181).
 */
export async function askPanel(
  engines: readonly AnswerEngine[],
  panel: Panel,
  brand: string,
  opts: { now?: () => Date; log?: (message: string, cause?: unknown) => void } = {},
): Promise<StoredAnswer[]> {
  const now = opts.now ?? (() => new Date());
  const prompts = panel.prompts.slice(0, IMPOSTOR_PROMPTS_PER_ENGINE);
  const perEngine = await Promise.all(
    engines.map(async (engine) => {
      const out: StoredAnswer[] = [];
      for (const p of prompts) {
        const question = questionFor(p, brand);
        const base = { engineId: engine.id, engine: engine.name, promptId: p.id, intent: p.intent, question, askedAt: now().toISOString() };
        try {
          const a = await engine.answer(question, { promptId: p.id, intent: p.intent });
          const citations = [...new Set(a.citations.filter((c) => typeof c === "string" && c.trim()))].slice(0, IMPOSTOR_CITATIONS_MAX).map((c) => clip(c.trim(), EVIDENCE_DETAIL_MAX_CHARS));
          out.push({ ...base, text: clip(typeof a.text === "string" ? a.text : "", IMPOSTOR_ANSWER_MAX_CHARS), citations });
        } catch (e) {
          opts.log?.(`crawlspace: ${engine.name} did not answer "${p.id}"`, e);
          out.push({ ...base, text: "", citations: [], error: NO_ANSWER });
        }
      }
      return out;
    }),
  );
  return perEngine.flat();
}
