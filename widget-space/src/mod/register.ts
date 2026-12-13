import type { On } from "claude-code";
import { SET_TOOL_FULL } from "./spec.js";

/**
 * Registers widget-space's hooks.
 *
 * @param on - The engine's hook registrar.
 */
export function register(on: On) {
  on("tool.offer", { tool: SET_TOOL_FULL }, () => ({ isOffered: false }));
}
