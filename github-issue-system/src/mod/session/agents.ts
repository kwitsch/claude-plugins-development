import { at, str } from "../github/json.js";

const STATUSES = ["busy", "waiting", "idle"] as const;

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/**
 * Reads `claude agents --json`: the sessions by id with their status word (`sessionId` or `id`; an unknown status
 * counts `busy`). Anything that is no list is unknown, never an empty list.
 *
 * @param stdout - The command's output.
 * @returns The sessions, or null when the output is not readable.
 */
export function parseAgents(stdout: string) {
  let raw: unknown;

  try {
    raw = JSON.parse(stdout);
  } catch {
    return null;
  }

  const list: unknown = Array.isArray(raw) ? raw : at(raw, "sessions");

  if (!Array.isArray(list)) {
    return null;
  }

  const entries = list
    .map((item: unknown) => {
      const sid = str(at(item, "sessionId"));
      const id = sid === "" ? str(at(item, "id")) : sid;
      const status = STATUSES.find((s) => s === str(at(item, "status"))) ?? "busy";

      return [id, status] as const;
    })
    .filter(([id]) => id !== "");

  return new Map(entries);
}

/**
 * The session id `claude --bg` prints: the first UUID of its output.
 *
 * @param stdout - The command's output.
 * @returns The id, or undefined.
 */
export const parseSessionId = (stdout: string) => UUID.exec(stdout)?.[0];
