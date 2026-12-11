import { INSTRUCTIONS, OPTIONS, SIZES } from "./question.js";

/** The model of the plain fallback. */
export const FALLBACK_MODEL = "claude-opus-5-5";

/** What the plain model call is told. */
export const MODEL_SYSTEM = "You size software tasks. Answer with the option name only (S, M, L or XL), nothing else.";

const MODEL_TAIL = `\n\n${INSTRUCTIONS}\n\nOptions:\n${SIZES.map((s) => `${s}: ${OPTIONS[s]}`).join("\n")}`;

/**
 * The prompt of the plain model fallback.
 *
 * @param state - The task text and subsystem lines.
 * @returns The prompt.
 */
export function modelPrompt(state: string) {
  return `Task:\n${state}${MODEL_TAIL}`;
}
