// Shared helpers of jev-api's vitest-only tests: the default `request` call with one valid question per type. The mod
// tests in claude-tests/ keep a copy (kit.ts), which tests/kit-drift.test.ts holds in step with this file.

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
