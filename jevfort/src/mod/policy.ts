import type { EstimateModel } from "./effort/estimate.js";

/**
 * Session models whose effort is estimated on every turn. On the others the effort is estimated on the loop's first
 * turn only and then held, so a later change of effort does not rewrite the prompt cache.
 */
export const EVERY_TURN_MODELS: ReadonlyArray<EstimateModel> = ["sonnet", "opus"];

/** The least probability that one read-only action answers the whole prompt: d1-2b gives 0.94 or more to such prompts and 0.81 to "explain this file". */
export const SINGLE_ACTION = 0.9;

/** The least probability of the action Jev takes itself. */
export const TAKE_THRESHOLD = 0.85;

/**
 * Whether a file lies inside this session's scratchpad directory, `<root>/claude-<digits>/<project slug>/<session id>/scratchpad/<at least one segment>`.
 * The project slug is not checked: it comes from the session-start directory, which differs from the cwd in a worktree.
 *
 * @param file - The absolute path of the file.
 * @param sessionId - The session id.
 * @param roots - The candidate temp roots (`CLAUDE_CODE_TMPDIR`, `TMPDIR`, `/tmp`).
 * @returns Whether the path is a file below the session's scratchpad; any `..` segment rejects it.
 */
export function inScratchpad(file: string, sessionId: string, roots: ReadonlyArray<string>) {
  if (!file.startsWith("/") || file.startsWith("//") || file.includes("\\") || !sessionId) {
    return false;
  }

  const segs = file.split("/");

  if (segs.includes("..")) {
    return false;
  }

  const path = `/${segs.filter((seg) => seg !== "" && seg !== ".").join("/")}`;

  for (const root of roots) {
    const prefix = `${root.replace(/\/+$/, "")}/`;

    if (prefix === "/" || !path.startsWith(prefix)) {
      continue;
    }

    const rest = path.slice(prefix.length).split("/");

    if (rest.length >= 5 && /^claude-\d+$/.test(rest[0]) && rest[2] === sessionId && rest[3] === "scratchpad") {
      return true;
    }
  }

  return false;
}
