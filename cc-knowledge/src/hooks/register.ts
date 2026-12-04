const REROUTE_TARGET = "cc-knowledge:claude-code-expert";

/** An `Agent`/`Task` call as the hook sees it: the tool name plus its input fields. */
type AgentCall = { tool: string; subagent_type?: unknown };

type Json = string | number | boolean | null | Array<Json> | { [key: string]: Json };

/** The rest of the hook chain: passes the (possibly rewritten) call on. */
type Next = (e: AgentCall) => Promise<Json>;

/** The `on` registrar of the module: the one hooked event with its tool matcher. */
type On = (event: "tool.call", matcher: { tool: Array<string> }, hook: (_$: unknown, e: AgentCall, next: Next) => Promise<Json>) => void;

function normalize(value: unknown) {
  return (typeof value === "string" ? value : "")
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, "-")
    .replaceAll(/^-+|-+$/g, "");
}

function rerouteType(subagentType: unknown) {
  return normalize(subagentType) === "claude-code-guide" ? REROUTE_TARGET : subagentType;
}

/**
 * Registers the module's hook.
 *
 * @param on - The engine's hook registrar.
 */
export function register(on: On) {
  on("tool.call", { tool: ["Agent", "Task"] }, function reroute(_$, e, next) {
    const subagent_type = rerouteType(e.subagent_type);

    return next(subagent_type === e.subagent_type ? e : { ...e, subagent_type });
  });
}
