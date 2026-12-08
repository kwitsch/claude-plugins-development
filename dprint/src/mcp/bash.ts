import { statSync } from "node:fs";
import path from "node:path";
import { findConfig } from "../skills/dprint/find-config.js";
import { slowRoots, watchCache } from "./caches.js";
import { overrideKey } from "./cwd-state.js";
import { gitChanged } from "./git.js";
import type { HookInput } from "./hook-input-types.js";
import { errText } from "./io.js";
import { notice, takeNotices } from "./notices.js";
import { inScope, scopeOf } from "./scope.js";
import type { Scope } from "./scope.js";
import { dprintFilePaths } from "./watch-list.js";
import { formatOnDisk } from "./write.js";

const bashStart = new Map<string, number>();

const BASH_START_TTL_MS = 24 * 60 * 60 * 1000;

const WATCH_RETRY_MS = 60_000;

const WATCH_EMPTY_RETRY_MS = 5 * 60_000;

const SLOW_STAT_MS = Number(process.env.DPRINT_HOOKS_SLOW_STAT_MS ?? "0.2");

const STAT_SAMPLE = 16;

const MTIME_SLACK_MS = { fast: 1000, slow: 5000 };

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
