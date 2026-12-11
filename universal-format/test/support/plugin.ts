import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { formatPre } from "../../src/mcp/handlers.ts";
import type { HookResult } from "../../src/mcp/handlers.ts";

process.env.HOME = mkdtempSync(path.join(tmpdir(), "uf-home-"));

delete process.env.CLAUDE_CONFIG_DIR;

export { formatPre };

/**
 * The rewritten Write input of a result; a `{}` answer or an Edit rewrite fails the assertion that reads it.
 *
 * @param res - The `formatPre` result.
 * @returns The hook output with `updatedInput` narrowed to `{ file_path, content }`.
 */
export function expectWrite(res: HookResult) {
  const out = res.hookSpecificOutput;

  if (out === undefined || !("content" in out.updatedInput)) {
    throw new Error(`expected a rewritten Write, got ${JSON.stringify(res)}`);
  }

  return { ...out, updatedInput: out.updatedInput };
}

/**
 * The rewritten Edit input of a result; a `{}` answer or a Write rewrite fails the assertion that reads it.
 *
 * @param res - The `formatPre` result.
 * @returns The hook output with `updatedInput` narrowed to `{ file_path, old_string, new_string, replace_all }`.
 */
export function expectEdit(res: HookResult) {
  const out = res.hookSpecificOutput;

  if (out === undefined || !("old_string" in out.updatedInput)) {
    throw new Error(`expected a rewritten Edit, got ${JSON.stringify(res)}`);
  }

  return { ...out, updatedInput: out.updatedInput };
}

/**
 * A fresh temporary directory.
 *
 * @param prefix - Its name prefix.
 * @returns The directory path.
 */
export const tmp = (prefix: string): string => mkdtempSync(path.join(tmpdir(), prefix));
