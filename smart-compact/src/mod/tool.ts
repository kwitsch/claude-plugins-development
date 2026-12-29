/** The tool's bare name (`mcp__smart-compact__compact` once registered). */
export const COMPACT_TOOL = "compact";

/** The tool a skill or the model calls to have the conversation compacted. */
export const COMPACT_SPEC = {
  name: COMPACT_TOOL,
  description: "Has the conversation compacted; the answer says when: at an interactive session's next turn end, after which it continues with a prompt to go on, or before the next step of a headless run. Use it between the phases of a long task, with `instructions` naming what the summary must keep.",
  isDeferred: true,
  inputSchema: {
    type: "object",
    properties: { instructions: { type: "string", description: "What the summary should keep or stress." } },
  },
} as const;

/** The longest instructions text passed on, in code points. */
export const INSTRUCTIONS_MAX = 2000;

/**
 * Reads the tool's input.
 *
 * @param input - The `tool.call` event.
 * @returns `{ instructions }` (absent when empty), or `{ error }`.
 */
export function parseCompactInput(input: unknown) {
  const raw = typeof input === "object" && input !== null ? (input as { instructions?: unknown }).instructions : undefined;

  if (raw === undefined) {
    return { instructions: undefined };
  }

  if (typeof raw !== "string") {
    return { error: "instructions must be a string" };
  }

  const text = [...raw.trim()].slice(0, INSTRUCTIONS_MAX).join("");

  return { instructions: text === "" ? undefined : text };
}
