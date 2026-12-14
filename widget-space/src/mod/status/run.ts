import { messageOf } from "../text.js";
import { sharedLimits } from "./limits.js";
import type { LimitsIo, OwnReading } from "./limits.js";
import { refreshStatus } from "./refresh.js";
import type { StatusCache, StatusIo } from "./refresh.js";

/** The refresh interval. */
export const TICK_MS = 10_000;

/** What survives between hooks: the saved contents, this session's rate-limit stamp (kept across `start`: the host snapshot survives `/clear`), the timer and the busy flag. */
export type StatusState = { cache: StatusCache; own: { current: OwnReading | undefined }; timer: { cancel(): void } | undefined; busy: boolean; isDirty: boolean };

/** The engine calls the runner needs, as closures built from one hook's `$`. */
export type StatusDeps = StatusIo & LimitsIo & {
  /** `$.clock.every`. */
  every(ms: number, run: () => void): { cancel(): void };
  /** A debug log line. */
  debug(text: string): void;
};

/**
 * A fresh state for the statusbar widgets' refresh.
 *
 * @returns An empty cache, no own reading, no timer, not busy.
 */
export const newStatusState = () => ({ cache: new Map(), own: { current: undefined }, timer: undefined, busy: false, isDirty: false }) satisfies StatusState;

/**
 * The refresh of the built-in statusbar widgets: the usage it reads passes through `sharedLimits`, so the 5-hour and 7-day figures are the freshest of this session's and the one other sessions share through `$.store` (an idle session picks up their consumption at the next tick); a refresh asked while one runs makes that one run again when it ends (the state it read may be stale) and logs a failure; `tick` starts the
 * 10 s timer unless one runs, then refreshes; `start` (session start) drops the timer and the cache first; `stop` cancels the timer.
 *
 * @param state - The state shared by the hooks.
 * @param deps - The engine closures of this hook.
 * @returns The three actions.
 */
export function statusRunner(state: StatusState, deps: StatusDeps) {
  const io: StatusIo = {
    ...deps,
    usage: async () => {
      const u = await deps.usage();

      const rateLimits = await sharedLimits(state.own, deps, u.rateLimits);

      return rateLimits === undefined ? u : { ...u, rateLimits };
    },
  };

  const refresh = async () => {
    if (state.busy) {
      state.isDirty = true;

      return;
    }

    state.busy = true;

    try {
      do {
        state.isDirty = false;

        await refreshStatus(io, state.cache);
      } while (state.isDirty);
    } catch (error) {
      deps.debug(`refreshing the statusbar widgets failed: ${messageOf(error)}`);
    } finally {
      state.busy = false;
    }
  };

  const arm = () => {
    if (state.timer !== undefined) {
      return;
    }

    try {
      state.timer = deps.every(TICK_MS, () => {
        void refresh();
      });
    } catch (error) {
      deps.debug(`arming the statusbar timer failed: ${messageOf(error)}`);
    }
  };

  const stop = () => {
    state.timer?.cancel();

    state.timer = undefined;
  };

  const tick = async () => {
    arm();

    await refresh();
  };

  const start = async () => {
    stop();

    state.cache.clear();

    await refresh();

    arm();
  };

  return { tick, stop, start };
}
