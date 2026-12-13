import { at, str } from "../github/json.js";

const STATUSES = ["busy", "waiting", "idle"] as const;

const SHORT = /backgrounded\s*·\s*([0-9a-f]{8})\b/i;

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/**
 * Reads `claude agents --json`: the sessions by id with their status word. A session is listed under its full
 * `sessionId` and its short `id` (what `claude --bg` prints); an unknown status counts `idle` (it is not known to
 * work) and a finished turn (`state: "done"`) counts `done`. Anything that is no list is unknown, never an empty list.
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

  const entries = list.flatMap((item: unknown) => {
    const found = STATUSES.find((s) => s === str(at(item, "status"))) ?? "idle";
    const status = str(at(item, "state")) === "done" && found === "idle" ? ("done" as const) : found;

    return [str(at(item, "sessionId")), str(at(item, "id"))].flatMap((id) => (id === "" ? [] : [[id, status] as const]));
  });

  return new Map(entries);
}

/**
 * The short form of a session id, which is what `claude stop`, `claude rm` and `claude attach` take (they refuse the
 * full UUID): its first 8 hex characters. Anything else is returned as it is.
 *
 * @param id - A short or full session id.
 * @returns The short id.
 */
export const shortId = (id: string) => (/^[0-9a-f]{8}-/i.test(id) ? id.slice(0, 8) : id);

/**
 * The session id `claude --bg` prints: the short id of its `backgrounded · <id>` line (8 hex characters), else the
 * first UUID of its output.
 *
 * @param stdout - The command's output.
 * @returns The id, or undefined.
 */
export const parseSessionId = (stdout: string) => SHORT.exec(stdout)?.[1] ?? UUID.exec(stdout)?.[0];

/**
 * The sessions of `claude agents --json` as rows (id, name, directory), to find one by the worktree name it was started with.
 *
 * @param stdout - The command's output.
 * @returns The rows; empty when the output is not readable.
 */
export function parseAgentRows(stdout: string) {
  let raw: unknown;

  try {
    raw = JSON.parse(stdout);
  } catch {
    return [];
  }

  const list: unknown = Array.isArray(raw) ? raw : at(raw, "sessions");

  return (Array.isArray(list) ? list : []).flatMap((item: unknown) => {
    const sid = str(at(item, "sessionId"));
    const id = sid === "" ? str(at(item, "id")) : sid;

    return id === "" ? [] : [{ id, short: str(at(item, "id")), name: str(at(item, "name")), cwd: str(at(item, "cwd")) }];
  });
}
