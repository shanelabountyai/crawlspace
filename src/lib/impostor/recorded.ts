import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import type { AnswerEngine, EngineAnswer, Intent } from "./types";

export const IMPOSTOR_FIXTURES_DIR = join(process.cwd(), "fixtures", "impostor");

const AnswerSchema = z.object({ text: z.string(), citations: z.array(z.string()) }).strict();
const RecordingSchema = z
  .object({
    note: z.string(),
    engine: z.object({ id: z.string().min(1), name: z.string().min(1) }).strict(),
    /** Answers by prompt id; a prompt with no entry gets `default`. */
    answers: z.record(z.string(), AnswerSchema),
    default: AnswerSchema,
  })
  .strict();

/**
 * An answer engine that replays committed answers (tests and e2e; no network, D-25, D-174). Every question it was
 * asked is kept in `asked`, so a test can assert that a rerun asked nothing.
 */
export class RecordedEngine implements AnswerEngine {
  readonly asked: { question: string; promptId: string; intent: Intent }[] = [];
  constructor(
    readonly id: string,
    readonly name: string,
    private readonly answers: Record<string, EngineAnswer>,
    private readonly fallback: EngineAnswer,
    private readonly failWith?: Error,
  ) {}

  static fromFixture(file: string): RecordedEngine {
    if (!/^[a-z0-9.-]+$/.test(file)) throw new Error(`invalid recorded answers name: ${file}`);
    const r = RecordingSchema.parse(JSON.parse(readFileSync(join(IMPOSTOR_FIXTURES_DIR, file), "utf8")));
    return new RecordedEngine(r.engine.id, r.engine.name, r.answers, r.default);
  }

  /** An engine whose every answer fails (tests of the per-answer error path). */
  static failing(message = "recorded failure"): RecordedEngine {
    return new RecordedEngine("failing", "failing recorded engine", {}, { text: "", citations: [] }, new Error(message));
  }

  async answer(question: string, meta: { promptId: string; intent: Intent }): Promise<EngineAnswer> {
    this.asked.push({ question, ...meta });
    if (this.failWith) throw this.failWith;
    const a = this.answers[meta.promptId] ?? this.fallback;
    return { text: a.text, citations: [...a.citations] };
  }
}
