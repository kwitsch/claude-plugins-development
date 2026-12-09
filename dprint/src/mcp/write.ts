import { realish } from "@shared/scope.js";
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { findConfig } from "../skills/dprint/find-config.js";
import { acquireChangeSlot, overCap, releaseChangeSlot } from "./change-slots.js";
import { overrideKey } from "./cwd-state.js";
import { changed } from "./edit.js";
import { gitDirOf } from "./git.js";
import type { HookInput } from "./hook-input-types.js";
import { digest, errText, execFileAsync, utf8, written } from "./io.js";
import { client } from "./lsp-clients.js";
import { queueNotice } from "./notices.js";
import { inScope, scopeOf } from "./scope.js";
import type { Scope } from "./scope.js";

const LOCK_WAIT_MS = Number(process.env.DPRINT_HOOKS_LOCK_WAIT_MS ?? "5000");

const LOCK_POLL_MS = 100;

const MERGE_STAGED = /^(?:DD|AU|UD|UA|DU|AA|UU|[MADRCT] )$/;

const MERGE_MARKERS = ["MERGE_HEAD", "rebase-merge", "rebase-apply"];

/**
 * PostToolUse `Write|Edit` hook: remember the content Edit/Write wrote, so {@link fileChanged} leaves it alone.
 *
 * @param args - Hook input: `cwd`, `agent_id`, `session_id`, `scratchpad_dir` and `tool_input.file_path`.
 * @returns `{}` (fail open on every error).
 */
export function fileWritten(args: HookInput<"file_written"> = {}) {
  try {
    const sc = scopeOf(args);
    const s = sc && inScope(sc, args.tool_input?.file_path ?? "");

    if (sc && s && findConfig(sc.root) !== null) {
      written.set(s.real, digest(readFileSync(s.fp, "utf8")));
    }
  } catch (error) {
    process.stderr.write(
      `[dprint-hooks] file_written failed open: ${errText(error)}\n`,
    );
  }

  return {};
}

export async function formatOnDisk(sc: Scope, s: { fp: string; real: string }, signal?: AbortSignal) {
  try {
    if (signal?.aborted) {
      return false;
    }

    if (overCap(statSync(s.fp).size, s.fp)) {
      return false;
    }

    const gitDir = gitDirOf(path.dirname(s.real));
    const lockEnd = Date.now() + LOCK_WAIT_MS;

    while (gitDir !== null && existsSync(path.join(gitDir, "index.lock")) && Date.now() < lockEnd) {
      await sleep(LOCK_POLL_MS);

      if (signal?.aborted) {
        return false;
      }
    }

    if (!(await acquireChangeSlot(s.fp))) {
      return false;
    }

    try {
      if (signal?.aborted) {
        return false;
      }

      if (overCap(statSync(s.fp).size, s.fp)) {
        return false;
      }

      const text = utf8.decode(readFileSync(s.fp));

      if (written.get(s.real) === digest(text)) {
        return false;
      }

      const lf = text.replaceAll("\r\n", "\n");

      if (lf.includes("\r")) {
        return false;
      }

      if (text !== lf && /(?<!\r)\n/.test(text)) {
        return false;
      }

      try {
        const { stdout } = await execFileAsync(
          "git",
          ["--literal-pathspecs", "--no-optional-locks", "status", "--porcelain", "--untracked-files=normal", "--ignored=matching", "--", s.real],
          { cwd: path.dirname(s.real), encoding: "utf8", timeout: 10_000 },
        );

        if (stdout === "" || stdout.startsWith("!!")) {
          return false;
        }

        if (gitDir !== null && MERGE_STAGED.test(stdout.slice(0, 2)) && MERGE_MARKERS.some((m) => existsSync(path.join(gitDir, m)))) {
          return false;
        }
      } catch {
      }

      if (signal?.aborted) {
        return false;
      }

      const out = changed(
        await client(sc.root, sc.root + "\0file_changed").format(pathToFileURL(s.fp).href, lf),
        lf,
      );

      if (out === null || signal?.aborted) {
        return false;
      }

      const final = text === lf ? out : out.replaceAll("\n", "\r\n");

      if (realish(s.fp) !== s.real) {
        return false;
      }

      if (utf8.decode(readFileSync(s.fp)) !== text) {
        return false;
      }

      if (written.get(s.real) === digest(text)) {
        return false;
      }

      writeFileSync(s.fp, final);

      written.set(s.real, digest(final));

      return true;
    } finally {
      releaseChangeSlot();
    }
  } catch (error) {
    process.stderr.write(
      `[dprint-hooks] format_on_disk failed open: ${errText(error)}\n`,
    );

    return false;
  }
}

/**
 * FileChanged hook: format a watched file inside the cwd on disk after a change not made by Edit/Write.
 *
 * @remarks
 * Skips `unlink` events, files out of {@link inScope} and cwds without a dprint config; the rest is
 * {@link formatOnDisk}. A rewrite is queued for {@link drainNotices}, since FileChanged has no channel to the model.
 * Never returns `watchPaths`, so Claude Code keeps its watch list.
 *
 * @param args - Hook input: `cwd`, `agent_id`, `session_id`, `scratchpad_dir`, `file_path` and `event`.
 * @returns `{}` (fail open on every error).
 */
export async function fileChanged(
  args: HookInput<"file_changed"> = {},
  signal?: AbortSignal,
) {
  try {
    if (args.event === "unlink") {
      return {};
    }

    const sc = scopeOf(args);
    const s = sc && inScope(sc, args.file_path ?? "");

    if (!sc || !s || findConfig(sc.root) === null) {
      return {};
    }

    if (await formatOnDisk(sc, s, signal)) {
      const k = overrideKey(args);

      queueNotice(k, s.fp);
    }
  } catch (error) {
    process.stderr.write(
      `[dprint-hooks] file_changed failed open: ${errText(error)}\n`,
    );
  }

  return {};
}
