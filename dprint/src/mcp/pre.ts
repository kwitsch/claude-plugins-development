import { readFileSync, statSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { findConfig } from "../skills/dprint/find-config.js";
import { overCap } from "./change-slots.js";
import { applyEdit, changed, trimToEdit } from "./edit.js";
import { isGitIgnored } from "./git.js";
import type { HookInput } from "./hook-input-types.js";
import { errText } from "./io.js";
import { client } from "./lsp-clients.js";
import type { UpdatedInput } from "./result.js";
import { inScope, scopeOf } from "./scope.js";

// oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
const lineCursor = (text: string): (idx: number) => number => {
  let n = 0;
  let nl = text.indexOf("\n");

  return (idx) => {
    while (nl !== -1 && nl < idx) {
      n++;

      nl = text.indexOf("\n", nl + 1);
    }

    return n;
  };
};

function done(updatedInput: UpdatedInput, fp: string) {
  return {
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      updatedInput,
      additionalContext: `dprint: reformatted ${fp}; re-read it before further string-based edits. This reformat is intentional and exempt from "surgical/minimal-diff" change-scope rules — do not revert or redo it by hand to shrink the diff.`,
    },
  };
}

/**
 * PreToolUse `Write|Edit` hook: format the write or edit via `dprint lsp` before it lands.
 *
 * @remarks
 * Write: whole-file `formatting` of `content`. Edit: apply the edit in memory, whole-document `formatting` of
 * the edited text, then {@link trimToEdit} keeps the result a minimal `old_string`/`new_string` pair, accepted
 * when it reproduces dprint's output, or else formats exactly like it (one extra whole-document format). Only files
 * {@link inScope} of {@link scopeOf} are formatted: real path (symlinks resolved, dangling links rejected)
 * inside the effective cwd, not an {@link isExcludedPath} path, not gitignored ({@link isGitIgnored}) and not
 * inside the session scratchpad; without
 * a known cwd nothing is formatted. Nothing is formatted (and no `dprint lsp`
 * spawned) unless the effective cwd or an ancestor holds one of `CONFIG_NAMES` (`findConfig`, never above the git repository or worktree root). Edits on CRLF files are trimmed on the
 * LF-normalized text Claude Code's Edit matches against.
 *
 * @param args - Hook input: `cwd`, `session_id`, `agent_id`, `scratchpad_dir`, `tool_name` and `tool_input`.
 * @returns The rewritten tool input, or `{}` on every guard and error (fail open).
 */
export async function formatPre(
  args: HookInput<"format_pre"> = {},
  signal?: AbortSignal,
) {
  try {
    const ti = args.tool_input ?? {};
    const sc = scopeOf(args);
    const s = sc && inScope(sc, ti.file_path ?? "");

    if (!sc || !s) {
      return {};
    }

    const root = sc.root;
    const fp = s.fp;

    if (findConfig(root) === null) {
      return {};
    }

    if (args.tool_name === "Write" && overCap(Buffer.byteLength(ti.content ?? ""), fp)) {
      return {};
    }

    if (args.tool_name === "Edit" && overCap(statSync(fp).size + Buffer.byteLength(ti.new_string ?? ""), fp)) {
      return {};
    }

    if (await isGitIgnored(s.real)) {
      return {};
    }

    if (signal?.aborted) {
      return {};
    }

    if (args.tool_name === "Edit" && overCap(statSync(fp).size + Buffer.byteLength(ti.new_string ?? ""), fp)) {
      return {};
    }

    const uri = pathToFileURL(fp).href;

    if (args.tool_name === "Write") {
      const content = ti.content ?? "";

      const F = await client(root).format(uri, content);

      const out = changed(F, content);

      if (out === null) {
        return {};
      }

      return done({ file_path: fp, content: out }, fp);
    }

    if (args.tool_name === "Edit") {
      const O = readFileSync(fp, "utf8").replaceAll("\r\n", "\n");

      if (O.includes("\r")) {
        return {};
      }

      let oldStr = ti.old_string ?? "";
      const newStr = ti.new_string ?? "";
      const replaceAll = ti.replace_all === "true";

      if (replaceAll && oldStr !== "") {
        const grow = Buffer.byteLength(newStr) - Buffer.byteLength(oldStr);

        if (grow > 0 && overCap(Buffer.byteLength(O) + (O.split(oldStr).length - 1) * grow, fp)) {
          return {};
        }
      }

      let M = applyEdit(O, oldStr, newStr, replaceAll);

      if (M === null) {
        return {};
      }

      if (newStr === "" && !oldStr.endsWith("\n") && O.includes(oldStr + "\n")) {
        oldStr += "\n";

        M = applyEdit(O, oldStr, newStr, replaceAll);

        if (M === null) {
          return {};
        }
      }

      const occ: Array<number> = [];

      for (
        let i = O.indexOf(oldStr);
        i !== -1;
        i = replaceAll ? O.indexOf(oldStr, i + oldStr.length) : -1
      ) {
        occ.push(i);
      }

      const lineAt = lineCursor(O);
      // oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
      const editLines = occ.map((i): [number, number] => [lineAt(i), lineAt(i + oldStr.length - 1)]);

      const lsp = client(root);

      const F = await lsp.format(uri, M);

      const out = changed(F, M);

      if (out === null) {
        return {};
      }

      const r = trimToEdit(O, out, editLines);

      if (!r) {
        return {};
      }

      const R = O.replace(r.oldString, () => r.newString);

      if (signal?.aborted) {
        return {};
      }

      if (R !== out && out !== ((await lsp.format(uri, R)) ?? R)) {
        return {};
      }

      return done(
        {
          file_path: fp,
          old_string: r.oldString,
          new_string: r.newString,
          replace_all: false,
        },
        fp,
      );
    }

    return {};
  } catch (error) {
    process.stderr.write(
      `[dprint-hooks] format_pre failed open: ${errText(error)}\n`,
    );

    return {};
  }
}
