// Shared helpers of jev-api's mod tests (claude-tests/*.test.ts): the default `request` call with one valid question per
// type. The tests run under vitest on src/ and under `claude plugin test` on the built plugin, so this file imports only
// `claude-code/testing`; its constants are copies, kept in step with tests/support/questions.ts by tests/kit-drift.test.ts.
import type { mock } from "claude-code/testing";
import type { TestApi } from "claude-code/testing";

/** The test's `on`, taken from the kit's own types. */
export type On = Parameters<typeof mock.clock>[0];

/** The test's `$`. */
export type Runner = TestApi;

/** The tool result of a `request` call: its answers, or the error it was denied with. */
export type Result = { result?: string; deny?: string };

/**
 * The full name the engine gives a tool of jev-api.
 *
 * @param type - The bare tool name.
 * @returns `mcp__jev-api__<type>`.
 */
export const TOOL = (type: string) => `mcp__jev-api__${type}`;

/** The state every default call asks about. */
export const STATE = "Hello there!";

/** One valid question per type, as the request carries it. */
export const QUESTION: Record<string, Record<string, unknown>> = {
  noul: { type: "noul", instructions: "Is this text a greeting?", criteria: { true: "a greeting", false: "anything else" } },
  choice: { type: "choice", instructions: "What is this text?", criteria: { greeting: "says hello", question: "asks something" } },
  score: { type: "score", instructions: "Rate the sentiment", criteria: ["negative", "neutral", "positive"] },
};

/** The `session.start` input of every test: the engine wants the working directory, the surface and the mode. */
export const START = { source: "startup", cwd: "/proj", surface: "terminal", isInteractive: true };

/**
 * The `request` call that asks one question of a type.
 *
 * @param type - The question type.
 * @param over - `instructions` and `criteria` replace the question's (also when `undefined`); every other field is the call's (`state`, `timeout`, `overflow`, or a whole `questions` array).
 * @returns The `tool.call` input.
 */
export const one = (type: string, over: Record<string, unknown> = {}) => {
  const { instructions, criteria, ...input } = over;
  const question: Record<string, unknown> = { ...QUESTION[type] };

  if ("instructions" in over) {
    question["instructions"] = instructions;
  }

  if ("criteria" in over) {
    question["criteria"] = criteria;
  }

  return { tool: TOOL("request"), state: STATE, questions: [question], ...input };
};

/**
 * Calls `request` with one question; an HTTP error status is taken over by Haiku, and most tests have no Haiku, so its
 * failure text is cut off to compare the HTTP error alone.
 *
 * @param $ - The test's `$`.
 * @param type - The question type.
 * @param input - Overrides, as {@link one} takes them.
 * @returns The tool result.
 */
export const call = async ($: Runner, type: string, input: Record<string, unknown> = {}): Promise<Result> => {
  const r = (await $.tool.call(one(type, input))) as Result;

  return r.deny === undefined ? r : { ...r, deny: r.deny.replace(/; fallback: [\s\S]*$/, "") };
};
