import type { Environment } from "../../src/mod/environment.js";
import { CHECK_FILE, GET_ENVIRONMENT, SIZE_TASK } from "./tools.ts";
import type { Runner } from "./types.ts";

const answerOf = (value: unknown) => {
  const answer: { result?: string; deny?: string } = typeof value === "object" && value !== null ? value : {};

  return answer;
};

/**
 * Calls size-task.
 *
 * @param $ - The test's `$`.
 * @param input - The tool input (default a typo task).
 * @returns The tool's result or refusal.
 */
export const size = async ($: Runner, input: { task?: unknown; subsystems?: unknown } = { task: "Fix a typo in the README." }) => answerOf(await $.tool.call({ tool: SIZE_TASK, ...input }));

/**
 * Calls get-environment.
 *
 * @param $ - The test's `$`.
 * @returns The tool's result or refusal.
 */
export const environment = async ($: Runner) => answerOf(await $.tool.call({ tool: GET_ENVIRONMENT }));

/**
 * Parses a get-environment answer.
 *
 * @param r - The tool's answer.
 * @returns The five flags.
 */
export const flags = (r: { result?: string }): Environment => JSON.parse(r.result ?? "null");

/**
 * Calls check-file.
 *
 * @param $ - The test's `$`.
 * @param input - The tool input.
 * @returns The tool's result or refusal.
 */
export const check = async ($: Runner, input: { path?: unknown; lenses?: unknown }) => answerOf(await $.tool.call({ tool: CHECK_FILE, ...input }));

/**
 * The JSON text check-file answers, keys in the answer's order.
 *
 * @param o - The answer's fields.
 * @returns The expected result text.
 */
export const fileAnswer = (o: { exists: boolean; bytes: number; lensHeaders?: Array<string>; lensFooters?: Array<string> }) => JSON.stringify({ exists: o.exists, bytes: o.bytes, lensHeaders: o.lensHeaders ?? [], lensFooters: o.lensFooters ?? [] });

/**
 * The fake stat's default size for a text.
 *
 * @param s - The text.
 * @returns Its UTF-8 byte length.
 */
export const bytesOf = (s: string) => new TextEncoder().encode(s).length;
