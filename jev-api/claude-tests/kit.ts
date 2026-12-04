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

/**
 * Narrows an untyped engine value to a plain object.
 *
 * @param v - The value.
 * @returns The object; throws for anything else.
 */
// oxlint-disable-next-line quality/no-unsafe-dictionary-type -- narrows an untyped engine value of any shape
export const asRecord = (v: unknown): Record<string, unknown> => {
  if (typeof v === "object" && v !== null && !Array.isArray(v)) {
    return Object.fromEntries(Object.entries(v));
  }

  throw new Error("not a plain object");
};

/**
 * Reads the answer or the denial of a tool call.
 *
 * @param v - What `$.tool.call` resolved with.
 * @returns The {@link Result}.
 */
export const toResult = (v: unknown): Result => {
  const o = asRecord(v);
  const out: Result = {};

  if (typeof o["result"] === "string") {
    out.result = o["result"];
  }

  if (typeof o["deny"] === "string") {
    out.deny = o["deny"];
  }

  return out;
};

/**
 * Reads the `init` of an `http.fetch` event.
 *
 * @param v - The event's `init`.
 * @returns Its method, headers and body.
 */
export const initOf = (v: unknown) => {
  const o = asRecord(v);

  return { method: String(o["method"]), headers: Object.fromEntries(Object.entries(asRecord(o["headers"] ?? {})).map(([name, value]) => [name, String(value)])), body: String(o["body"]) };
};

/**
 * Reads a stored density sample.
 *
 * @param v - The stored value.
 * @returns Its `v` and `n`.
 */
export const learned = (v: unknown) => {
  const o = asRecord(v);

  return { v: Number(o["v"]), n: Number(o["n"]) };
};

/** A JSON-like test payload; `undefined` stands for a field a test leaves out or breaks on purpose. */
export type TestJson = string | number | boolean | null | undefined | Array<TestJson> | { [k: string]: TestJson };

/** The state every default call asks about. */
export const STATE = "Hello there!";

interface TestQuestion {
  [field: string]: TestJson;
}

export interface JsonTable {
  [key: string]: TestJson;
}

export interface StringTable {
  [key: string]: string;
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
