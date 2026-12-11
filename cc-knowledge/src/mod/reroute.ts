/** The agent type the built-in `claude-code-guide` runs as. */
export const REROUTE_TARGET = "cc-knowledge:claude-code-expert";

function normalize(value: unknown) {
  return (typeof value === "string" ? value : "")
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, "-")
    .replaceAll(/^-+|-+$/g, "");
}

/**
 * Whether a `subagent_type` names the built-in guide, in any spelling (lowercased, separator runs collapsed to `-`).
 *
 * @param subagentType - The call's `subagent_type`, of any type.
 * @returns True for the guide.
 */
export function isGuide(subagentType: unknown) {
  return normalize(subagentType) === "claude-code-guide";
}
