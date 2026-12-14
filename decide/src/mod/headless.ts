import { isRecord } from "./text/json.js";

/** The headless tool's bare name (`mcp__decide__headless` once registered). */
export const HEADLESS_TOOL = "headless";

/** The headless tool: on, off or status. */
export const HEADLESS_SPEC = {
  name: HEADLESS_TOOL,
  description: "Turns decide's headless mode on or off for this session, or reports it. Headless: open questions are decided for the user and the user is notified once the task is done.",
  isDeferred: true,
  inputSchema: {
    type: "object",
    properties: {
      mode: { type: "string", enum: ["on", "off", "status"], description: "on, off, or status to report the mode." },
      checked: { type: "boolean", description: "The toolbar checkbox's new state: true is on, false is off. Wins over mode." },
    },
  },
} as const;

/** The refusal of an AskUserQuestion call while headless is on. */
export const ASK_DENY = "decide: headless mode is on, the user is not available. Do not call AskUserQuestion. Write the open questions with their options into your final answer and end the turn: decide decides them and sends the decisions back.";

/** The second line of the headless tool's answer while headless is on. */
export const HEADLESS_ON_LINE = "At every turn end decide judges your final answer: open questions are decided for the user and sent back, an early stop gets a prompt to continue, and the user is notified once the task is done. Never call AskUserQuestion; end the turn with the open questions in your final answer instead.";

/**
 * Reads the `headless` tool's input (the `tool.call` event, whose input fields sit at top level).
 *
 * @param input - The event.
 * @returns `{ mode }` (`checked` true is `on`, false is `off`; without it `mode` is read), or `{ error }`.
 */
export function parseHeadlessInput(input: unknown) {
  const checked = isRecord(input) ? input["checked"] : undefined;

  if (typeof checked === "boolean") {
    return { mode: checked ? ("on" as const) : ("off" as const) };
  }

  const mode = isRecord(input) ? input["mode"] : undefined;

  if (mode === "on" || mode === "off" || mode === "status") {
    return { mode };
  }

  return { error: "mode must be on, off or status" };
}
