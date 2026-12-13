import { isRecord } from "../text.js";

/** The repository of the main session's cwd, as `gh repo view` names it. */
export type Repo = { owner: string; name: string; nameWithOwner: string; url: string; defaultBranch: string };

/**
 * Walks a parsed JSON value along record keys.
 *
 * @param v - The value.
 * @param keys - The keys, outermost first.
 * @returns The value found, or undefined when a step is no record.
 */
export function at(v: unknown, ...keys: ReadonlyArray<string>) {
  let cur = v;

  for (const k of keys) {
    cur = isRecord(cur) ? cur[k] : undefined;
  }

  return cur;
}

/**
 * A string value, or "".
 *
 * @param v - The value.
 * @returns The string.
 */
export const str = (v: unknown) => (typeof v === "string" ? v : "");

/**
 * A finite number value, or undefined.
 *
 * @param v - The value.
 * @returns The number.
 */
export const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

/**
 * The `nodes` array of a GraphQL connection, or [].
 *
 * @param v - The connection.
 * @returns Its nodes.
 */
export function nodes(v: unknown) {
  const list = at(v, "nodes");
  const out: ReadonlyArray<unknown> = Array.isArray(list) ? list : [];

  return out;
}

/**
 * Reads `gh repo view --json nameWithOwner,url,defaultBranchRef`.
 *
 * @param json - The parsed output.
 * @returns The repository, or undefined when a field is missing.
 */
export function readRepo(json: unknown) {
  const nameWithOwner = str(at(json, "nameWithOwner"));
  const [owner = "", name = ""] = nameWithOwner.split("/");
  const defaultBranch = str(at(json, "defaultBranchRef", "name"));

  if (owner === "" || name === "" || defaultBranch === "") {
    return undefined;
  }

  return { owner, name, nameWithOwner, url: str(at(json, "url")), defaultBranch } satisfies Repo;
}
