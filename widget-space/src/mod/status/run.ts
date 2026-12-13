import { refreshStatus } from "./refresh.js";
import type { StatusCache, StatusIo } from "./refresh.js";

/** The refresh interval. */
export const TICK_MS = 10_000;

/** What survives between hooks: the saved contents, the timer and the busy flag. */
export type StatusState = { cache: StatusCache; timer: { cancel(): void } | undefined; busy: boolean; isDirty: boolean };

/** The engine calls the runner needs, as closures built from one hook's `$`. */
export type StatusDeps = StatusIo & {
  /** `$.clock.every`. */
  every(ms: number, run: () => void): { cancel(): void };
  /** A debug log line. */
  debug(text: string): void;
};

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * A fresh state for the statusbar widgets' refresh.
 *
 * @returns An empty cache, no timer, not busy.
 */
export const newStatusState = () => ({ cache: new Map(), timer: undefined, busy: false, isDirty: false });

/**
 * The refresh of the built-in statusbar widgets: a refresh asked while one runs makes that one run again when it ends (the state it read may be stale) and logs a failure; `tick` starts the
 * 10 s timer unless one runs, then refreshes; `start` (session start) drops the timer and the cache first; `stop` cancels the timer.
 *
 * @param state - The state shared by the hooks.
 * @param deps - The engine closures of this hook.
 * @returns The three actions.
 */
export function statusRunner(state: StatusState, deps: StatusDeps) {
  const refresh = async () => {
    if (state.busy) {
      state.isDirty = true;

      return;
    }

    state.busy = true;

    try {
      do {
        state.isDirty = false;

        await refreshStatus(deps, state.cache);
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
