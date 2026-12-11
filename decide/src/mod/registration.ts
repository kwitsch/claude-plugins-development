import { HEADLESS_TOOL } from "./headless.js";
import { messageOf } from "./text/chars.js";

const RETRY_BASE_MS = 5000;

const MAX_RETRY_MS = 300_000;

/** The headless tool's registration and its retry state while registering fails. */
export type RegState = { registered: boolean; pending: Promise<void> | undefined; failures: number; retryAt: number };

/**
 * A registration state before the first attempt.
 *
 * @returns The state.
 */
export const freshRegState = () => ({ registered: false, pending: undefined, failures: 0, retryAt: 0 }) satisfies RegState;

type RegIo = { register(): Promise<void>; wait(p: Promise<void>): Promise<void>; log(text: string): void };

/**
 * Registers the headless tool unless it is registered or an attempt runs; a failure is retried at a later hook with
 * back-off (`$.tool.register` rejects until the session is bound), never memoized. Logs the first failure only.
 *
 * @param st - The registration state.
 * @param io - `register` calls `$.tool.register(HEADLESS_SPEC)`, `wait` waits for the attempt within the hook's wait, `log` logs.
 */
export async function ensureRegistered(st: RegState, io: RegIo) {
  if (!st.registered && st.pending === undefined && st.retryAt <= performance.now()) {
    st.pending = io
      .register()
      .then(() => {
        st.registered = true;
        st.failures = 0;
      })
      .catch((error: unknown) => {
        const n = ++st.failures;

        st.retryAt = performance.now() + (n === 1 ? 0 : Math.min(MAX_RETRY_MS, RETRY_BASE_MS * 2 ** (n - 2)));

        if (n === 1) {
          io.log(`registering ${HEADLESS_TOOL} failed: ${messageOf(error)}`);
        }
      })
      .finally(() => {
        st.pending = undefined;
      });
  }

  if (st.pending !== undefined) {
    await io.wait(st.pending);
  }
}
