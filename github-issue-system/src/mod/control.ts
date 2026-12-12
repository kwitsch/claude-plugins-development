import { isRecord } from "./text.js";

/** The control tool's bare name (`mcp__github-issue-system__issues` once registered). */
export const CONTROL_TOOL = "issues";

/** The control tool: on, off or status. */
export const CONTROL_SPEC = {
  name: CONTROL_TOOL,
  description: "Turns the github-issue-system loop for this repository on or off, or reports its tickets. On: every minute it starts background sessions for your open bug and enhancement issues, reviews their pull requests and merges the approved ones.",
  isDeferred: true,
  inputSchema: {
    type: "object",
    properties: { mode: { type: "string", enum: ["on", "off", "status"], description: "on, off, or status to list the tickets." } },
    required: ["mode"],
  },
} as const;

/** The refusal of `on` outside an interactive session. */
export const ISSUES_BATCH_REFUSAL = "issues: the loop runs only in an interactive session; it is not started in claude -p or a background session.";

/** The answer of `off`. */
export const OFF_ANSWER = "issues: off";

/**
 * The answer of `on`.
 *
 * @param repo - `owner/name`.
 * @returns The answer.
 */
export const onAnswer = (repo: string) => `issues: on for ${repo}`;

/**
 * Reads the control tool's input (the `tool.call` event, whose input fields sit at top level).
 *
 * @param input - The event.
 * @returns `{ mode }`, or `{ error }`.
 */
export function parseControlInput(input: unknown) {
  const mode = isRecord(input) ? input["mode"] : undefined;

  if (mode === "on" || mode === "off" || mode === "status") {
    return { mode };
  }

  return { error: "mode must be on, off or status" };
}
