import { LIMITS } from "../limits.js";
import { cut, messageOf, printable } from "../text.js";
import { at } from "./json.js";

/** What one `gh`/`claude` run answers (the `Io.run` result). */
export type RunResult = { code: number; stdout: string; stderr: string };

type Runner = { run(argv: ReadonlyArray<string>, init?: { stdin?: string; timeoutMs?: number }): Promise<RunResult> };

const label = (argv: ReadonlyArray<string>) => argv.slice(0, 3).join(" ");

/**
 * Runs a `gh` command and answers its stdout; a non-zero exit throws (a GitHub failure ends the tick).
 *
 * @param io - The runner.
 * @param argv - The command, `gh` first.
 * @returns The stdout.
 */
export async function gh(io: Runner, argv: ReadonlyArray<string>) {
  const r = await io.run(argv, { timeoutMs: LIMITS.CALL_TIMEOUT_MS });

  if (r.code !== 0) {
    throw new Error(`${label(argv)} failed (exit ${String(r.code)}): ${cut(printable(r.stderr.trim(), false), 200)}`);
  }

  return r.stdout;
}

/**
 * Runs a `gh` command and parses its stdout as JSON; a failure or non-JSON output throws.
 *
 * @param io - The runner.
 * @param argv - The command, `gh` first.
 * @returns The parsed value.
 */
export async function ghJson(io: Runner, argv: ReadonlyArray<string>) {
  const out = await gh(io, argv);

  try {
    const v: unknown = JSON.parse(out);

    return v;
  } catch (error) {
    throw new Error(`${label(argv)} printed no JSON: ${messageOf(error)}`, { cause: error });
  }
}

/**
 * The argv of `gh api graphql` with a query and its variables (`-f` strings, `-F` numbers).
 *
 * @param query - The GraphQL query.
 * @param vars - The variables.
 * @returns The argv.
 */
export function graphqlArgv(query: string, vars: Readonly<Record<string, string | number>>) {
  const argv = ["gh", "api", "graphql", "-f", `query=${query}`];

  for (const [k, v] of Object.entries(vars)) {
    argv.push(typeof v === "number" ? "-F" : "-f", `${k}=${String(v)}`);
  }

  return argv;
}

/**
 * Posts an issue comment, the body on stdin (`--body-file -`).
 *
 * @param io - The runner.
 * @param issue - The issue number.
 * @param body - The comment body.
 * @returns Whether gh succeeded.
 */
export async function postComment(io: Runner, issue: number, body: string) {
  const r = await io.run(["gh", "issue", "comment", String(issue), "--body-file", "-"], { stdin: body, timeoutMs: LIMITS.CALL_TIMEOUT_MS });

  return r.code === 0;
}

/**
 * Reads a connection's `pageInfo`: whether another page follows and the cursor for it.
 *
 * @param connection - A parsed GraphQL connection.
 * @returns The next cursor, or undefined for the last page.
 */
export function nextCursor(connection: unknown) {
  const next = at(connection, "pageInfo", "hasNextPage") === true ? at(connection, "pageInfo", "endCursor") : undefined;

  return typeof next === "string" && next !== "" ? next : undefined;
}
