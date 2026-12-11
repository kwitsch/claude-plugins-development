import type { ModelUsage } from "claude-code";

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
