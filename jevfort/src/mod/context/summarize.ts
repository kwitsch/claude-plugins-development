import type { ModelUsage } from "claude-code";
import type { Io } from "../engine/io.js";
import { messageOf } from "../jev/errors.js";
import { clip } from "./context.js";

/** The small model that reports the result. */
export const SUMMARY_MODEL = "claude-haiku-5-5";

/** The system prompt of the summary request. */
export const SYSTEM = [
  "You report the result of one action (a command run or a file read) to a developer, inside Claude Code.",
  "Answer the developer's request using only the action's output. Lead with the outcome (for tests: how many passed or failed, and which failed).",
  "Be brief: give the outcome and only the detail the developer needs to act on it, in Markdown. Do not suggest next steps unless something failed. Never invent details that are not in the output.",
].join(" ");

export type { ModelUsage } from "claude-code";

/** The summary, or why there is none. */
export type Summary = { ok: true; text: string; usage: ModelUsage } | { ok: false; reason: string };

/**
 * Reports an action's output through the small model.
 *
 * @param io - The engine.
 * @param request - The user's request.
 * @param action - The action taken.
 * @param output - Its output.
 * @returns The summary, or why there is none.
 */
export async function summarizeResult(io: Pick<Io, "complete">, request: string, action: string, output: string) {
  const r = await io.complete({
    model: SUMMARY_MODEL,
    system: SYSTEM,
    prompt: `Request: ${clip(request, 2000)}\nAction: ${action}\nOutput:\n${clip(output, 12_000)}`,
    maxTokens: 600,
    timeoutMs: 20_000,
  }).catch((error: unknown) => ({ isAnswered: false as const, reason: messageOf(error) }));

  if (!r.isAnswered) {
    return { ok: false, reason: r.reason } satisfies Summary;
  }

  const text = r.text.trim();

  return text ? ({ ok: true, text, usage: r.usage } satisfies Summary) : ({ ok: false, reason: "empty-reply" } satisfies Summary);
}
