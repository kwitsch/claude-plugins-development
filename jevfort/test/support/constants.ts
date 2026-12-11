import type { SessionStartInput } from "claude-code";
import type { On } from "./types.ts";
import { REQUEST_TOOL, TOOL_PREFIX } from "./world.ts";

/** The session's working directory. */
export const CWD = "/proj";
/** The session id the fake answers. */
export const SID = "sid-1";

/** The listing of a jev-api that has the request tool. */
export const JEV_TOOLS = [{ name: REQUEST_TOOL, description: "Ask Jev several questions", mcp: true }];
/** The removed jev-api single-question tools, which lack the request tool. */
export const SINGLE_TOOLS = ["noul", "choice", "score"].map((t) => ({ name: TOOL_PREFIX + t, description: `Ask Jev a ${t} question`, mcp: true }));

/** The `session.start` input of every test that starts a session. */
export const START = { cwd: CWD, surface: "terminal", isInteractive: true } satisfies SessionStartInput;

/**
 * The stub `session.start` needs beneath jevfort: the event's end.
 *
 * @param on - The test's `on`.
 */
export function sessionStubs(on: On): void {
  on("session.start", async () => ({ cwd: CWD }));
}
