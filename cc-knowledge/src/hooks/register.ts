import type { Register } from "claude-code";

const REROUTE_TARGET = "cc-knowledge:claude-code-expert";

function normalize(value: unknown) {
  return (typeof value === "string" ? value : "")
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, "-")
    .replaceAll(/^-+|-+$/g, "");
}

function rerouteType(subagentType: string | undefined) {
  return normalize(subagentType) === "claude-code-guide" ? REROUTE_TARGET : subagentType;
}

/**
 * Registers the module's hook.
 *
 * @param on - The engine's hook registrar.
 */
export const register: Register = (on) => {
  on("tool.call", { tool: "Agent" }, function reroute(_$, e, next) {
    const subagent_type = rerouteType(e.subagent_type);

    return next(subagent_type === e.subagent_type ? e : { ...e, subagent_type });
  });
};
