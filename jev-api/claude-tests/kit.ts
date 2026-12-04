import { toResult } from "./readers.js";
import type { Result } from "./readers.js";
import type { Runner, TestJson } from "./shapes.js";

/**
 * The full name the engine gives a tool of jev-api.
 *
 * @param type - The bare tool name.
 * @returns `mcp__jev-api__<type>`.
 */
export const TOOL = (type: string) => `mcp__jev-api__${type}`;

/** The state every default call asks about. */
export const STATE = "Hello there!";

interface TestQuestion {
  [field: string]: TestJson;
}

interface QuestionTable {
  [type: string]: TestQuestion;
}

/** One valid question per type, as the request carries it. */
export const QUESTION: QuestionTable = {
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
export const one = (type: string, over: Record<string, TestJson> = {}) => {
  const { instructions, criteria, ...input } = over;
  const question: TestQuestion = { ...QUESTION[type] };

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
export const call = async ($: Runner, type: string, input: Record<string, TestJson> = {}): Promise<Result> => {
  const r = toResult(await $.tool.call(one(type, input)));

  return r.deny === undefined ? r : { ...r, deny: r.deny.replace(/; fallback: [\s\S]*$/, "") };
};
