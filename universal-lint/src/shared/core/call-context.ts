import { AsyncLocalStorage } from "node:async_hooks";
import process from "node:process";
import { probeCache } from "../tools/probe.js";

export const dirEntries = new Map<string, Set<string> | null>();

export const callCtx = new AsyncLocalStorage<{ t0: number; signal: AbortSignal }>();

/**
 * Runs one tool call inside its own context: the memos are cleared, deadlines count from the call's start and
 * `spawnGroup` honours `signal`.
 *
 * @param signal - Aborted when the client cancels the call.
 * @param fn - The call's work.
 * @returns What `fn` resolves to.
 */
export function runInCall<T>(signal: AbortSignal, fn: () => Promise<T>) {
  probeCache.clear();

  dirEntries.clear();

  return callCtx.run({ t0: performance.now(), signal }, fn);
}

/** Abort reason of a call its client cancelled (or that was dropped because the server closes); any other reason is the call's own deadline. */
export const CANCELLED = "cancelled";

/**
 * Whether the current call was cancelled by its client: the work is dropped and the journal records it claimed stay
 * for the next lint or the Stop sweep. A call that ran into its own deadline is not cancelled: a hanging file is not
 * linted again for another full deadline at every stop.
 *
 * @returns True inside a call whose signal aborted with `CANCELLED`.
 */
export function callCancelled() {
  const s = callCtx.getStore()?.signal;

  return s?.aborted === true && s.reason === CANCELLED;
}

export function elapsedMs() {
  const c = callCtx.getStore();

  return c ? performance.now() - c.t0 : process.uptime() * 1000;
}
