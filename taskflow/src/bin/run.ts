import { spawnSync } from "node:child_process";
import { DeadlineError } from "./errors.js";

/** Per-spawn timeout cap in milliseconds. */
export const SPAWN_TIMEOUT_MS = 120_000;

const CLEANUP_TIMEOUT_MS = 10_000;

/** The outcome of one {@link run} call. */
export type RunResult = {
  /** The program ran and exited 0 (a spawn error or a timeout counts as failure, like bash's 127). */
  ok: boolean;
  /** Captured stdout with trailing newlines removed, as `$(...)` does. */
  out: string;
  /** Captured stderr, trimmed. */
  err: string;
  /** The spawn error code (`ENOENT` for a missing program, `ETIMEDOUT` for a timeout), when there was one. */
  code?: string;
};

let deadline = Infinity;

let clock: () => number = Date.now;

let spawnTimeout = SPAWN_TIMEOUT_MS;

/**
 * Sets the absolute deadline for all later spawns and poll sleeps.
 *
 * @param atMs - Epoch milliseconds; `Infinity` removes the deadline (the default).
 * @param now - The clock the deadline is measured on (default `Date.now`).
 * @param spawnTimeoutMs - The per-spawn cap (default {@link SPAWN_TIMEOUT_MS}).
 */
export function setDeadline(atMs: number, now: () => number = Date.now, spawnTimeoutMs: number = SPAWN_TIMEOUT_MS) {
  deadline = atMs;

  clock = now;

  spawnTimeout = spawnTimeoutMs;
}

/**
 * Runs a command without a shell in the caller's cwd. stdin is ignored; stdout and stderr are always captured, never
 * inherited or re-emitted; the spawn times out after min(SPAWN_TIMEOUT_MS, time left until the deadline).
 *
 * @param cmd - Program, looked up on PATH.
 * @param args - Arguments.
 * @param cleanup - A cleanup spawn: ignores the deadline and times out after 10 s (the only way past the deadline).
 * @returns The outcome, see {@link RunResult}.
 * @throws {@link DeadlineError} when the deadline passed before the spawn, or when a spawn whose timeout was capped to
 * the time left timed out. Neither applies with `cleanup`.
 */
export function run(cmd: string, args: Array<string>, cleanup = false) {
  const left = cleanup ? Infinity : deadline - clock();

  if (left <= 0) {
    throw new DeadlineError(`deadline reached before running ${cmd}`);
  }

  const r = spawnSync(cmd, args, { stdio: ["ignore", "pipe", "pipe"], encoding: "utf8", maxBuffer: 256 * 1024 * 1024, timeout: cleanup ? CLEANUP_TIMEOUT_MS : Math.min(spawnTimeout, left) });
  const spawnError: NodeJS.ErrnoException | undefined = r.error;
  const code = spawnError?.code;

  if (code === "ETIMEDOUT" && left < spawnTimeout) {
    throw new DeadlineError(`deadline reached while running ${cmd}`);
  }

  const result: RunResult = {
    ok: r.error === undefined && r.status === 0,
    out: typeof r.stdout === "string" ? r.stdout.replace(/\n+$/, "") : "",
    err: typeof r.stderr === "string" ? r.stderr.trim() : "",
  };

  if (code !== undefined) {
    result.code = code;
  }

  return result;
}

export function sleep(seconds: number) {
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return;
  }

  const ms = Math.min(seconds * 1000, deadline - clock());

  if (ms > 0) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  }
}
