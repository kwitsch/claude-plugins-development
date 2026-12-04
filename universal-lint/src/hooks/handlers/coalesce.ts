import type { SpawnSyncReturns } from "node:child_process";
import { statSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { elapsedMs } from "../core/call-context.js";
import { FILE_CHANGED_BUDGET_MS } from "../core/timeouts.js";

const projectLocks = new Set<string>();

export const projectLast = new Map<string, number>();

/**
 * Run a whole-project check (`tsc -p`, `go vet <dir>`, `cargo ... --manifest-path`) once per FileChanged burst and
 * project, in this server process's memory. Skips (returns null) when the last completed run of this session for
 * `key` (its start in `projectLast`) is newer than `file`'s ctime and not in the future: a completed run started after
 * the file's last change, so it reported this file's findings to this session (a report reaches only its own
 * session). Otherwise waits while another call holds the lock (`projectLocks`, shared by all sessions of the process),
 * re-checking the coverage every 100 ms (async sleep), until the elapsed call time reaches
 * `FILE_CHANGED_BUDGET_MS - reserveMs`, after which it runs unlocked. No `await` lies between the lock test and the
 * claim, so the claim is exclusive. The lock is released in a `finally` after `run` settled; the stamp is written only
 * for a run without error or signal. A stat error runs unlocked (fail open). FileChanged only: `lintResolved` enables
 * it from `hookEventName`.
 *
 * @param key - Project key (`hashPath` of `<tool name>:<tsconfig path | package dir | Cargo.toml path>`).
 * @param file - The changed file (its ctime decides whether the last completed run covers it).
 * @param reserveMs - The check's spawn timeout; the lock wait stops this long before `FILE_CHANGED_BUDGET_MS`.
 * @param run - Spawns the check (async, a `spawnGroup` result).
 * @param session - The FileChanged payload's session id (empty when missing): the coverage stamp is per session.
 * @returns `run`'s result, or null when a completed run of this session already covers `file`.
 */
export async function coalesceProjectCheck(key: string, file: string, reserveMs: number, run: () => Promise<SpawnSyncReturns<string>>, session = "") {
  const stampKey = `${key}\0${session}`;
  let changed: number;

  try {
    changed = statSync(file).ctimeMs;
  } catch {
    return await run();
  }

  const covered = () => {
    const t = projectLast.get(stampKey);

    return t !== undefined && t > changed && t <= Date.now();
  };

  for (;;) {
    if (covered()) {
      return null;
    }

    if (!projectLocks.has(key)) {
      break;
    }

    if (elapsedMs() >= FILE_CHANGED_BUDGET_MS - reserveMs) {
      return await run();
    }

    await sleep(100);
  }

  projectLocks.add(key);

  try {
    const start = Date.now();

    const r = await run();

    if (!r.error && !r.signal) {
      projectLast.set(stampKey, start);
    }

    return r;
  } finally {
    projectLocks.delete(key);
  }
}
