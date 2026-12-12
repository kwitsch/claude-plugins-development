/** jev-api's request tool as the session lists it (plugin `jev-api`, server `jev`). */
export const JEV_TOOL = "mcp__plugin_jev-api_jev__request";

/** jev-api's own deadline for one request, in seconds (`timeout`). The mod waits a little longer. */
export const JEV_TIMEOUT_S = 8;

/** The input of jev-api's request tool as github-issue-system sends it (without `tool`). */
export type JevInput = {
  state: string;
  timeout: number;
  overflow: "error";
  questions: ReadonlyArray<{ type: "choice" | "noul"; instructions: string; criteria: Readonly<Record<string, string>> }>;
};

/**
 * A jev-api request input with the plugin's deadline and overflow mode.
 *
 * @param state - The text the questions are about.
 * @param questions - The questions.
 * @returns The tool input (without `tool`).
 */
export const jevInput = (state: string, questions: JevInput["questions"]) => ({ state, timeout: JEV_TIMEOUT_S, overflow: "error", questions }) satisfies JevInput;

/**
 * The `tool.check` verdict for a call of jev-api's request tool: github-issue-system's own call (origin plugin
 * `github-issue-system`) turns a bare ask into allow; a rule's ask, a deny and an allow stay as they are, as does every
 * other caller's call.
 *
 * @param plugin - The plugin that made the call (`next.origin.plugin`), undefined for a model call.
 * @param base - The verdict beneath.
 * @returns The verdict.
 */
export function ownJevCheck<V extends { decision: string; rule?: string | undefined }>(plugin: string | undefined, base: V) {
  // WARNING: only a bare ask is loosened (a reworded allow raises a warning, a rule's ask is the user's).
  return plugin === "github-issue-system" && base.decision === "ask" && base.rule === undefined ? { ...base, decision: "allow" as const, reason: "github-issue-system: its own jev-api request" } : base;
}
