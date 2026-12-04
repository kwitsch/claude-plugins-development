import { isExcludedPath, outside, realish } from "@shared/scope.js";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { findConfig } from "../skills/dprint/find-config.js";
import type { HookInput } from "./hook-input-types.js";
import { DprintLsp } from "./lsp.js";
import { dprintFilePaths } from "./watch-list.js";

/** The rewritten `Write` (`file_path`, `content`) or `Edit` (`file_path`, `old_string`, `new_string`, `replace_all`) input. */
type UpdatedInput = { file_path: string; content?: string; old_string?: string; new_string?: string; replace_all?: boolean };

/** Hook output: empty (`{}`) to let the event through unchanged, else a notice and, for `format_pre`, the rewritten tool input. */
export type HookResult = {
  /** Output for the hook's event; absent when the hook has nothing to say. */
  hookSpecificOutput?: {
    /** The event the output belongs to (`PreToolUse`, `PostToolUse` or `UserPromptSubmit`). */
    hookEventName: string;
    /** Replacement for the whole `Write`/`Edit` tool input (`format_pre` only). */
    updatedInput?: UpdatedInput;
    /** Notice to the model: a reformat it did not make itself. */
    additionalContext: string;
  };
};

/** One diff hunk: `a[aStart, aEnd)` was replaced by `b[bStart, bEnd)`; half-open line indices. */
type Hunk = {
  /** First replaced line in `a`. */
  aStart: number;
  /** First line in `a` after the replaced lines. */
  aEnd: number;
  /** First inserted line in `b`. */
  bStart: number;
  /** First line in `b` after the inserted lines. */
  bEnd: number;
};

/**
 * Apply an Edit exactly as Claude Code's Edit tool would.
 *
 * @param current - File content before the edit.
 * @param oldStr - `old_string`.
 * @param newStr - `new_string`.
 * @param replaceAll - `replace_all`.
 * @returns The edited content, or `null` when `oldStr` is empty, not found, or (without `replaceAll`) not
 * unique.
 */
export function applyEdit(
  current: string,
  oldStr: string,
  newStr: string,
  replaceAll: boolean,
) {
  if (oldStr === "") {
    return null;
  }

  if (replaceAll) {
    return current.includes(oldStr) ? current.split(oldStr).join(newStr) : null;
  }

  const idx = current.indexOf(oldStr);

  if (idx === -1) {
    return null;
  }

  if (current.indexOf(oldStr, idx + oldStr.length) !== -1) {
    return null;
  }

  return current.slice(0, idx) + newStr + current.slice(idx + oldStr.length);
}

/**
 * LCS line diff.
 *
 * @remarks
 * shortcut: O(n·m) memory on the lines between the common prefix and suffix; fine for source files, upgrade
 * to Myers if a \>20k-line file shows up.
 *
 * @param a - Original lines.
 * @param b - New lines.
 * @returns Ordered, non-overlapping hunks separated by at least one common line. Throws when the changed
 * middle exceeds 25M line pairs (the caller fails open instead of producing a near whole-file edit).
 */
export function lineDiff(a: Array<string>, b: Array<string>): Array<Hunk> {
  let pre = 0;

  while (pre < a.length && pre < b.length && a[pre] === b[pre]) {
    pre++;
  }

  let suf = 0;

  while (
    suf < a.length - pre
    && suf < b.length - pre
    && a[a.length - 1 - suf] === b[b.length - 1 - suf]
  ) {
    suf++;
  }

  if (pre > 0 || suf > 0) {
    return lineDiff(
      a.slice(pre, a.length - suf),
      b.slice(pre, b.length - suf),
    ).map((h) => ({
      aStart: h.aStart + pre,
      aEnd: h.aEnd + pre,
      bStart: h.bStart + pre,
      bEnd: h.bEnd + pre,
    }));
  }

  if (a.length * b.length > 25_000_000) {
    throw new Error("diff too large");
  }

  const n = a.length;
  const m = b.length;
  const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));

  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      L[i][j] = a[i] === b[j]
        ? L[i + 1][j + 1] + 1
        : Math.max(L[i + 1][j], L[i][j + 1]);
    }
  }

  const hunks: Array<Hunk> = [];
  let cur: Hunk | null = null;
  let i = 0;
  let j = 0;

  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) {
      if (cur) {
        hunks.push(cur);
      }

      cur = null;

      i++;

      j++;

      continue;
    }

    cur ??= { aStart: i, aEnd: i, bStart: j, bEnd: j };

    if (j < m && (i === n || L[i][j + 1] >= L[i + 1][j])) {
      cur.bEnd = ++j;
    } else {
      cur.aEnd = ++i;
    }
  }

  if (cur) {
    hunks.push(cur);
  }

  return hunks;
}

const splitLines = (t: string) => t.match(/[^\n]*\n|[^\n]+/g) ?? [];
const joinLines = (lines: Array<string>, x: number, y: number) => lines.slice(x, y).join("");

/**
 * Reduce a whole-file reformat to the part that touches the edit.
 *
 * @remarks
 * Keeps only the hunks of `diff(original, formatted)` that intersect or touch an edited line range, then
 * widens the kept span by common lines (alternating, upward first) until its original text occurs exactly
 * once in `original`. After 1000 single-line widening steps it jumps to the widest span available at once.
 *
 * @param original - File content before the edit (on disk).
 * @param formatted - Edited and formatted content.
 * @param editLines - Inclusive `[start, end]` line indices in `original` covered by the edit.
 * @returns One Edit whose `oldString` is verbatim, unique `original` text, or `null` when nothing is kept or
 * no unique `oldString` exists.
 */
export function trimToEdit(
  original: string,
  formatted: string,
  editLines: Array<[number, number]>,
) {
  const a = splitLines(original);
  const b = splitLines(formatted);
  const hunks = lineDiff(a, b);
  const kept: Array<number> = [];

  hunks.forEach((h, k) => {
    if (editLines.some(([s, e]) => h.aStart <= e + 1 && h.aEnd >= s)) {
      kept.push(k);
    }
  });

  if (kept.length === 0) {
    return null;
  }

  const first = kept[0];
  const last = kept.at(-1) ?? first;
  let aA = hunks[first].aStart;
  let bA = hunks[first].bStart;
  let aB = hunks[last].aEnd;
  let bB = hunks[last].bEnd;
  const lo = hunks[first - 1]?.aEnd ?? 0;
  const hi = hunks[last + 1]?.aStart ?? a.length;
  let steps = 0;

  for (let up = true;; up = !up) {
    if (++steps === 1001) {
      bA -= aA - lo;

      aA = lo;

      bB += hi - aB;

      aB = hi;
    }

    const oldString = joinLines(a, aA, aB);
    const i = original.indexOf(oldString);

    if (
      oldString !== ""
      && i !== -1
      && original.indexOf(oldString, i + 1) === -1
    ) {
      const newString = joinLines(b, bA, bB);

      return oldString === newString ? null : { oldString, newString };
    }

    if (up && aA > lo) {
      aA--;

      bA--;
    } else if (aB < hi) {
      aB++;

      bB++;
    } else if (aA > lo) {
      aA--;

      bA--;
    } else {
      return null;
    }
  }
}

const clients = new Map<string, DprintLsp>();

const client = (cwd: string, key = cwd) => {
  let c = clients.get(key);

  if (c) {
    clients.delete(key);
  } else {
    c = new DprintLsp({ cwd });

    for (const [k, old] of clients) {
      if (clients.size < MAX_CLIENTS) {
        break;
      }

      if (old.busy) {
        continue;
      }

      old.close();

      clients.delete(k);
    }
  }

  clients.set(key, c);

  return c;
};

const MAX_CLIENTS = 8;

const MAX_ACTIVE_CHANGES = 8;

const MAX_WAITING_CHANGES = 1000;

let activeChanges = 0;

const waitingChanges: Array<() => void> = [];

const MAX_CHANGED_BYTES = 1024 * 1024;

function overCap(bytes: number, fp: string) {
  if (bytes <= MAX_CHANGED_BYTES) {
    return false;
  }

  process.stderr.write(`[dprint-hooks] format skipped (over ${MAX_CHANGED_BYTES} bytes): ${fp}\n`);

  return true;
}

const cwdOverrides = new Map<string, string>();

const overrideKey = (args: {
  agent_id?: string;
  session_id?: string;
}) => args.agent_id || args.session_id || "";

const notices = new Map<string, Set<string>>();

const queueNotice = (k: string, fp: string) => {
  notices.set(k, (notices.get(k) ?? new Set()).add(fp));
};

const takeNotices = (k: string) => {
  const files = notices.get(k) ?? new Set<string>();

  notices.delete(k);

  return files;
};

const bashStart = new Map<string, number>();

const slowRoots = new Map<string, boolean>();

const BASH_START_TTL_MS = 24 * 60 * 60 * 1000;

const watchCache = new Map<string, { list: Promise<Array<{ fp: string; real: string }>>; at: number; retryMs: number | null }>();

const WATCH_RETRY_MS = 60_000;

const WATCH_EMPTY_RETRY_MS = 5 * 60_000;

function setCwd(
  args: { agent_id?: string; session_id?: string },
  cwd: string | undefined,
) {
  const key = overrideKey(args);

  if (key) {
    if (cwd) {
      cwdOverrides.set(key, cwd);
    } else {
      cwdOverrides.delete(key);
    }
  }

  if (cwd) {
    watchCache.delete(cwd);

    slowRoots.delete(cwd);
  }

  return {};
}

/**
 * CwdChanged hook: use `new_cwd` for this session's or subagent's later `format_pre` calls.
 *
 * @param args - Hook input with `new_cwd`, `session_id` and `agent_id`.
 * @returns `{}`.
 */
export const cwdChanged = (args: HookInput<"cwd_changed"> = {}) => setCwd(args, args.new_cwd);

/**
 * PostToolUse EnterWorktree hook: CwdChanged does not fire for it, so take the worktree path from the tool
 * response.
 *
 * @param args - Hook input with `tool_response.worktreePath`, `session_id` and `agent_id`.
 * @returns `{}`.
 */
export const worktreeEntered = (args: HookInput<"worktree_entered"> = {}) => setCwd(args, args.tool_response?.worktreePath);

/**
 * PostToolUse ExitWorktree hook: switch to the cwd the session is restored to (`restoredCwd`; the cwd from
 * before EnterWorktree, or Claude Code's fallback when that no longer exists), else the stale worktree root
 * would skip every file outside it.
 *
 * @param args - Hook input with `tool_response.restoredCwd`, `session_id` and `agent_id`.
 * @returns `{}`.
 */
export const worktreeExited = (args: HookInput<"worktree_exited"> = {}) => setCwd(args, args.tool_response?.restoredCwd);

/**
 * Kill every `dprint lsp` child (called when MCP stdin closes).
 */
export function disposeLsp() {
  for (const c of clients.values()) {
    c.close();
  }

  clients.clear();
}

/** Effective working directory of one hook call, resolved once for many {@link inScope} checks. */
type Scope = {
  /** Lexical effective cwd: the `dprint lsp` root and the `findConfig` start. */
  root: string;
  /** Real path of `root`. */
  realRoot: string;
  /** Lexical `path.resolve` of the session's `scratchpad_dir` (the fast-pass form of `realScratch`), or `null` when the payload has none. */
  scratch: string | null;
  /** Real path of the session's `scratchpad_dir`, or `null` when the payload has none. */
  realScratch: string | null;
};

/**
 * Resolve the effective cwd of a hook payload.
 *
 * @remarks
 * The cwd override of the session/subagent ({@link cwdOverrides}), else the payload's `cwd`; never the MCP
 * server's own `process.cwd()`.
 *
 * @param args - Hook input: `cwd`, `agent_id`, `session_id`, `scratchpad_dir`.
 * @returns The scope, or `null` when no cwd is known or a path cannot be resolved (callers skip).
 */
export function scopeOf(
  args: {
    cwd?: string;
    agent_id?: string;
    session_id?: string;
    scratchpad_dir?: string;
  } = {},
) {
  const key = overrideKey(args);
  const root = (key && cwdOverrides.get(key)) || args.cwd || "";

  if (!root) {
    return null;
  }

  try {
    return {
      root,
      realRoot: realish(root),
      scratch: args.scratchpad_dir && path.isAbsolute(args.scratchpad_dir) ? path.resolve(args.scratchpad_dir) : null,
      realScratch: args.scratchpad_dir ? realish(args.scratchpad_dir) : null,
    };
  } catch {
    return null;
  }
}

/**
 * Decide whether a file belongs to the scope and may be formatted.
 *
 * @param sc - Scope from {@link scopeOf}.
 * @param file - File path, absolute or relative to `sc.root`.
 * @returns `fp` (the path as Claude used it, resolved against `sc.root`) and `real` (its real path) when the
 * real path is strictly inside `sc.realRoot`, not an {@link isExcludedPath} path and not inside the scratchpad
 * (a lexical prefix test first, so a scratchpad hit makes no fs call; then the real path); else `null` (also for
 * an empty path, the cwd itself, or a dangling/unresolvable link).
 */
export function inScope(
  sc: Scope,
  file: string,
) {
  if (!file) {
    return null;
  }

  const fp = path.resolve(sc.root, file);

  if (sc.scratch !== null && !outside(path.relative(sc.scratch, fp))) {
    return null;
  }

  let real: string;

  try {
    real = realish(fp);
  } catch {
    return null;
  }

  const rel = path.relative(sc.realRoot, real);

  if (rel === "" || outside(rel) || isExcludedPath(rel)) {
    return null;
  }

  if (sc.realScratch !== null) {
    const sp = path.relative(sc.realScratch, real);

    if (sp === "" || !outside(sp)) {
      return null;
    }
  }

  return { fp, real };
}

const written = new Map<string, string>();

const digest = (text: string) => createHash("sha256").update(text).digest("base64");

const errText = (e: unknown) => e instanceof Error ? e.message : String(e);

const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

const execFileAsync = promisify(execFile);

const LOCK_WAIT_MS = Number(process.env.DPRINT_HOOKS_LOCK_WAIT_MS ?? "5000");
const LOCK_POLL_MS = 100;
const MERGE_STAGED = /^(?:DD|AU|UD|UA|DU|AA|UU|[MADRCT] )$/;
const MERGE_MARKERS = ["MERGE_HEAD", "rebase-merge", "rebase-apply"];

function gitDirOf(dir: string) {
  for (let d = dir;; d = path.dirname(d)) {
    const dotGit = path.join(d, ".git");
    let isDir: boolean;

    try {
      isDir = statSync(dotGit).isDirectory();
    } catch {
      if (d === path.dirname(d)) {
        return null;
      }

      continue;
    }

    if (isDir) {
      return dotGit;
    }

    try {
      const content = readFileSync(dotGit, "utf8");
      const target = content.startsWith("gitdir: ") ? content.slice(8).replace(/[\r\n]+$/, "") : "";

      return target ? path.resolve(d, target) : null;
    } catch {
      return null;
    }
  }
}

async function isGitIgnored(fp: string) {
  let cwd = path.dirname(fp);

  while (!existsSync(cwd) && cwd !== path.dirname(cwd)) {
    cwd = path.dirname(cwd);
  }

  try {
    await execFileAsync("git", ["--no-optional-locks", "check-ignore", "-q", "--", fp], { cwd, timeout: 10_000 });

    return true;
  } catch {
    return false;
  }
}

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

async function acquireChangeSlot(fp: string) {
  if (activeChanges < MAX_ACTIVE_CHANGES) {
    activeChanges++;
  } else if (waitingChanges.length >= MAX_WAITING_CHANGES) {
    process.stderr.write(`[dprint-hooks] file_changed dropped (${MAX_WAITING_CHANGES} waiting): ${fp}\n`);

    return false;
  } else {
    await new Promise<void>((wake) => {
      waitingChanges.push(wake);
    });
  }

  return true;
}

function releaseChangeSlot() {
  const next = waitingChanges.shift();

  if (next) {
    next();
  } else {
    activeChanges--;
  }
}

async function formatOnDisk(sc: Scope, s: { fp: string; real: string }, signal?: AbortSignal) {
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

function notice(args: { cwd?: string; agent_id?: string; session_id?: string }, event: string, files: Array<string>) {
  const sc = scopeOf(args);

  const name = (p: string) => {
    if (!sc) {
      return p;
    }

    const under = path.relative(sc.realRoot, p);

    return under !== "" && under !== ".." && !under.startsWith(".." + path.sep) && !path.isAbsolute(under) ? under : path.relative(sc.root, p);
  };

  const rel = files.map((p) => JSON.stringify(name(p))).join(", ");

  return {
    hookSpecificOutput: {
      hookEventName: event,
      additionalContext: `dprint reformatted after a change outside Edit/Write: ${rel}. Tool output from before this notice (cat, line lengths, diffs) shows the state BEFORE the formatting. Re-read the file before stating anything about its content and before further string-based edits.`,
    },
  };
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

function bashKey(args: HookInput<"bash_started"> & HookInput<"bash_finished">) {
  return overrideKey(args) + "\0" + (args.tool_use_id ?? "");
}

/**
 * PreToolUse `Bash` hook: remember when the Bash call started.
 *
 * @param args - Hook input: `cwd`, `session_id`, `agent_id` and `tool_use_id`.
 * @returns `{}`.
 */
export function bashStarted(args: HookInput<"bash_started"> = {}) {
  const now = Date.now();

  try {
    const sc = scopeOf(args);

    if (sc && findConfig(sc.root) !== null) {
      void cachedWatchList(sc);
    }
  } catch {
  }

  for (const [key, at] of bashStart) {
    if (now - at > BASH_START_TTL_MS) {
      bashStart.delete(key);
    }
  }

  bashStart.set(bashKey(args), now);

  return {};
}

async function cachedWatchList(sc: Scope) {
  const hit = watchCache.get(sc.root);

  if (hit && !(hit.retryMs !== null && Date.now() - hit.at > hit.retryMs)) {
    return hit.list;
  }

  const entry = { at: Date.now(), retryMs: null as number | null, list: Promise.resolve<Array<{ fp: string; real: string }>>([]) };

  entry.list = (async () => {
    const list: Array<{ fp: string; real: string }> = [];

    try {
      const shared = { ...sc, scratch: null, realScratch: null };

      for (const p of await dprintFilePaths(sc.root)) {
        const s = inScope(shared, p);

        if (s) {
          list.push(s);
        }
      }

      if (list.length === 0) {
        entry.retryMs = WATCH_EMPTY_RETRY_MS;
      }
    } catch (error) {
      entry.retryMs = WATCH_RETRY_MS;

      process.stderr.write(`[dprint-hooks] watch list failed: ${errText(error)}\n`);
    }

    return list;
  })();

  watchCache.set(sc.root, entry);

  return entry.list;
}

const SLOW_STAT_MS = Number(process.env.DPRINT_HOOKS_SLOW_STAT_MS ?? "0.2");

const STAT_SAMPLE = 16;

const MTIME_SLACK_MS = { fast: 1000, slow: 5000 };

function statsAreSlow(list: Array<{ fp: string }>) {
  if (SLOW_STAT_MS < 0) {
    return true;
  }

  const n = Math.min(STAT_SAMPLE, list.length);

  if (n === 0) {
    return false;
  }

  const step = Math.floor(list.length / n);
  const t0 = performance.now();

  for (let i = 0; i < n; i++) {
    try {
      statSync(list[i * step].fp);
    } catch {
    }
  }

  return (performance.now() - t0) / n > SLOW_STAT_MS;
}

// oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
async function gitChanged(root: string): Promise<((real: string) => boolean) | null> {
  try {
    const opts = { cwd: root, encoding: "utf8" as const, timeout: 10_000, maxBuffer: 64 * 1024 * 1024 };

    const [top, status] = await Promise.all([
      execFileAsync("git", ["--no-optional-locks", "rev-parse", "--show-toplevel"], opts),
      execFileAsync("git", ["--no-optional-locks", "status", "--porcelain", "-z", "--no-renames", "--ignore-submodules=none", "--untracked-files=normal"], opts),
    ]);

    const base = top.stdout.trim();

    if (!base) {
      return null;
    }

    const entries = new Set<string>();

    for (const entry of status.stdout.split("\0")) {
      if (entry.length < 4) {
        continue;
      }

      entries.add(path.join(base, entry.slice(3)).replace(/\/+$/, "").toLowerCase());
    }

    return (real) => {
      for (let p = real; p.length > base.length; p = path.dirname(p)) {
        if (entries.has(p.toLowerCase())) {
          return true;
        }
      }

      return false;
    };
  } catch {
    return null;
  }
}

/**
 * PostToolUse `Bash` hook: format the watched files the Bash call changed, right now, and tell the model.
 *
 * @remarks
 * FileChanged fires only after the Bash call ended, so its tool output shows the unformatted state. Every file of
 * the (cached) watch list with an mtime after the {@link bashStarted} time (minus 1 s for coarse file systems, 5 s on
 * file systems with slow stats, whose mtimes lag the clock) goes through {@link formatOnDisk}; on such a file system
 * ({@link statsAreSlow}) only the files git reports as changed ({@link gitChanged}) are stat-ed. False positives end
 * at its digest and git checks. {@link fileChanged} later sees the
 * recorded digest and stays silent, so nothing is formatted or reported twice. Does nothing without a preceding
 * `bash_started`, a dprint config or a watch list.
 *
 * @param args - Hook input: `cwd`, `agent_id`, `session_id`, `scratchpad_dir`, `tool_use_id` and `hook_event_name`
 * (`PostToolUse`, or `PostToolUseFailure` for a Bash call that exited non-zero).
 * @returns A PostToolUse (or PostToolUseFailure) notice naming the reformatted files, else `{}` (fail open).
 */
export async function bashFinished(args: HookInput<"bash_finished"> = {}, signal?: AbortSignal) {
  try {
    const k = overrideKey(args);
    const since = bashStart.get(bashKey(args));

    bashStart.delete(bashKey(args));

    const sc = scopeOf(args);

    if (since === undefined || !sc || findConfig(sc.root) === null) {
      return {};
    }

    const scratch = sc.realScratch;

    const list = (await cachedWatchList(sc)).filter(
      (f) => scratch === null || !(f.real === scratch || f.real.startsWith(scratch + path.sep)),
    );

    let slow = slowRoots.get(sc.root);

    if (slow === undefined) {
      slow = statsAreSlow(list);

      if (list.length > 0) {
        slowRoots.set(sc.root, slow);
      }
    }

    const changed = slow && (list.length >= STAT_SAMPLE || SLOW_STAT_MS < 0) ? await gitChanged(sc.root) : null;

    const slack = slow ? MTIME_SLACK_MS.slow : MTIME_SLACK_MS.fast;

    const touched = (changed ? list.filter((f) => changed(f.real)) : list).filter((f) => {
      try {
        return statSync(f.fp).mtimeMs > since - slack;
      } catch {
        return false;
      }
    });

    const formatted = new Set<string>();

    await Promise.all(touched.map(async (f) => {
      const s = inScope(sc, f.fp);

      if (s && (await formatOnDisk(sc, s, signal))) {
        formatted.add(s.fp);
      }
    }));

    if (signal?.aborted) {
      return {};
    }

    for (const f of takeNotices(k)) {
      formatted.add(f);
    }

    return formatted.size ? notice(args, args.hook_event_name === "PostToolUseFailure" ? "PostToolUseFailure" : "PostToolUse", [...formatted].sort()) : {};
  } catch (error) {
    process.stderr.write(
      `[dprint-hooks] bash_finished failed open: ${errText(error)}\n`,
    );

    return {};
  }
}

/**
 * PreToolUse and UserPromptSubmit hook: hand the model the reformats {@link fileChanged} queued since the last drain.
 *
 * @param args - Hook input: `hook_event_name`, `cwd`, `agent_id` and `session_id`.
 * @returns A notice naming the files, else `{}`; each file is reported once, and only to the session/agent it was queued for.
 */
export function drainNotices(args: HookInput<"drain_notices"> = {}) {
  const k = overrideKey(args);

  if (!args.hook_event_name) {
    return {};
  }

  const files = takeNotices(k);

  return files.size ? notice(args, args.hook_event_name, [...files].sort()) : {};
}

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

const changed = (F: string | null, input: string) => F === null || F === input || (F === "" && input !== "") ? null : F;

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
