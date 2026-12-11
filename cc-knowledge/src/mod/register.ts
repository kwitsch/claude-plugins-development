import type { Register } from "claude-code";
import { isGuide, REROUTE_TARGET } from "./reroute.ts";

/**
 * Registers the module's hook.
 *
 * @param on - The engine's hook registrar.
 */
export const register: Register = (on) => {
  on("tool.call", { tool: "Agent" }, function reroute(_$, e, next) {
    return next(isGuide(e.subagent_type) ? { ...e, subagent_type: REROUTE_TARGET } : e);
  });
};
