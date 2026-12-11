import type { ToolCheckInput, TurnCompleteInput, TurnStepInput } from "claude-code";
import { asRecord, isRecord } from "./records.ts";
import type { Chunk, Msg, Runner } from "./types.ts";

export const user = (text: string): Msg => ({ role: "user", text, toolUses: [] });

export const step: TurnStepInput = { turnId: "t1", index: 0, model: "claude-opus-5-5", effort: "high", messageCount: 1 };

/** An effort level of the session. */
export type Level = "low" | "medium" | "high" | "xhigh" | "max";

/**
 * A step 0 of a turn.
 *
 * @param turnId - The turn.
 * @param model - The session model.
 * @param effort - The session effort.
 * @returns The step.
 */
export const turnStep = (turnId: string, model: string, effort: Level): TurnStepInput => ({ turnId, index: 0, model, effort, messageCount: 1 });

/**
 * A step of the turn `t1`.
 *
 * @param index - The step index.
 * @param model - The session model.
 * @param effort - The session effort.
 * @returns The step.
 */
export const stepAt = (index: number, model = "claude-opus-5-5", effort: Level = "high"): TurnStepInput => ({ ...turnStep("t1", model, effort), index });

export const answered = (turnId: string, answer: string, extra: { agentId?: string } = {}) => ({ turnId, reason: "answer", answer, durationMs: 1, isAborted: false, ...extra }) satisfies TurnCompleteInput;

export const aborted = (turnId: string, answer: string) => ({ turnId, reason: "aborted", answer, durationMs: 1, isAborted: true }) satisfies TurnCompleteInput;

const isChunk = (v: unknown): v is Chunk => isRecord(v) && typeof v["kind"] === "string";

export async function drain(stream: AsyncGenerator<unknown, unknown>) {
  const chunks: Array<Chunk> = [];

  for (;;) {
    const n = await stream.next();

    if (n.done) {
      return { chunks, result: n.value };
    }

    if (isChunk(n.value)) {
      chunks.push(n.value);
    }
  }
}

export const toolId = (chunks: Array<Chunk>) => {
  const id = chunks.find((c) => c.kind === "tool")?.id;

  return typeof id === "string" ? id : "";
};

export const decision = async ($: Runner, input: ToolCheckInput) => asRecord(await $.tool.check(input))["decision"];
