import { SIZES } from "./copies.ts";
import type { Model, Run } from "./types.ts";

/** What get-environment answers in an empty world. */
export const ALL_FALSE = { jevApi: false, graphmind: false, ponytail: false, coderabbit: false, chisle: false, advisor: false };

/** `graphmind which` in a registered checkout: exit 0, the slug on stdout. */
export const WHICH_OK: Run = { exitCode: 0, stdout: "proj\n" };

/** `coderabbit auth status --agent` of an authenticated user. */
export const AUTH_OK: Run = { exitCode: 0, stdout: JSON.stringify({ authenticated: true }) };

/**
 * A plain model answer.
 *
 * @param text - The reply text.
 * @returns The `model.complete` stub answer.
 */
export const said = (text: string): Model => ({ value: { isAnswered: true, text, usage: { input_tokens: 1, output_tokens: 1 } } });

/** A failed model call. */
export const failed: Model = { value: { isAnswered: false, reason: "boom" } };

/**
 * jev-api's result text for one choice answer.
 *
 * @param choice - The option chosen.
 * @param probability - Its probability; the other three share the rest.
 * @returns The JSON array jev-api answers with.
 */
export function jevAnswer(choice: string, probability: number): string {
  const rest = (1 - probability) / 3;
  const probabilities = Object.fromEntries(SIZES.map((s) => [s, s === choice ? probability : rest]));

  return JSON.stringify([{ type: "choice", choice, confidence: probability / 2, probabilities }]);
}
