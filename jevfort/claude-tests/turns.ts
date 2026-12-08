import { asRecord, isRecord } from "./records.js";
import type { Chunk, Msg, Runner } from "./types.js";
import type { Dict } from "./world.js";

export const user = (text: string): Msg => ({ role: "user", text, toolUses: [] });

export const step = { turnId: "t1", index: 0, model: "claude-opus-5-5", effort: "high", messageCount: 1 };

export const answered = (turnId: string, answer: string, extra: Dict = {}) => ({ turnId, reason: "answer", answer, durationMs: 1, isAborted: false, ...extra });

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

export const decision = async ($: Runner, input: Dict) => asRecord(await $.tool.check(input))["decision"];
