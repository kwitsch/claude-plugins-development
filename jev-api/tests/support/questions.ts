/** A JSON-like test payload; `undefined` stands for a field a test leaves out or breaks on purpose. */
export type TestJson = string | number | boolean | null | undefined | Array<TestJson> | { [k: string]: TestJson };

/**
 * The full name the engine gives a tool of jev-api.
 *
 * @param type - The bare tool name.
 * @returns `mcp__jev-api__<type>`.
 */
export const TOOL = (type: string) => `mcp__jev-api__${type}`;

export interface TestQuestion {
  [field: string]: TestJson;
}

export interface JsonTable {
  [key: string]: TestJson;
}

export interface QuestionTable {
  [type: string]: TestQuestion;
}

/** The state every default call asks about. */
export const STATE = "Hello there!";

/** One valid question per type, as the request carries it. */
export const QUESTION: QuestionTable = {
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
