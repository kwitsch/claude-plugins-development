// oxlint-disable landmines/max-exports-per-module -- the headless tool: its spec and its registration with retry, which the mod and the tests import from this one module
import type { EngineInterface } from "claude-code";

/** What `$.tool.register` takes. */
export type ToolSpec = Parameters<EngineInterface["tool"]["register"]>[0];

/** The headless tool's bare name (`mcp__decide__headless` once registered). */
export const HEADLESS_TOOL = "headless";

/** The headless tool: on, off or status. */
export const HEADLESS_SPEC: ToolSpec = {
  name: HEADLESS_TOOL,
  description: "Turns decide's headless mode on or off for this session, or reports it. Headless: open questions are decided for the user and the user is notified once the task is done.",
  isDeferred: true,
  inputSchema: {
    type: "object",
    properties: { mode: { type: "string", enum: ["on", "off", "status"], description: "on, off, or status to report the mode." } },
    required: ["mode"],
  },
};

const RETRY_BASE_MS = 5000;

const MAX_RETRY_MS = 300_000;

/** The headless tool's registration: names it answers to, and the retry state while registering fails. */
export type RegState = { names: Set<string>; registered: boolean; pending: Promise<void> | undefined; logged: boolean; failures: number; retryAt: number };

/**
 * A registration state before the first attempt.
 *
 * @returns The state, answering to `mcp__decide__headless`.
 */
export const freshRegState = () => ({ names: new Set([`mcp__decide__${HEADLESS_TOOL}`]), registered: false, pending: undefined, logged: false, failures: 0, retryAt: 0 }) satisfies RegState;

/** What `ensureRegistered` needs from the engine. */
export type RegIo = { register(): Promise<{ tool?: string } | undefined>; wait(p: Promise<void>): Promise<void>; log(text: string): void };

/**
 * Registers the headless tool unless it is registered or an attempt runs; a failure is retried at a later hook with
 * back-off (`$.tool.register` rejects until the session is bound), never memoized. Logs the first failure only.
 *
 * @param st - The registration state.
 * @param io - `register` calls `$.tool.register(HEADLESS_SPEC)`, `wait` waits for the attempt within the hook's wait, `log` logs.
 */
export async function ensureRegistered(st: RegState, io: RegIo) {
  const now = Date.now();

  if (st.retryAt - now > MAX_RETRY_MS) {
    st.retryAt = 0;
  }

  if (!st.registered && st.pending === undefined && st.retryAt <= now) {
    st.pending = io
      .register()
      .then((r) => {
        if (typeof r?.tool === "string" && r.tool.startsWith("mcp__") && r.tool.endsWith(`__${HEADLESS_TOOL}`)) {
          st.names.add(r.tool);
        }

        st.registered = true;
        st.failures = 0;
      })
      .catch((error: unknown) => {
        const n = ++st.failures;

        st.retryAt = Date.now() + (n === 1 ? 0 : Math.min(MAX_RETRY_MS, RETRY_BASE_MS * 2 ** (n - 2)));

        if (!st.logged) {
          st.logged = true;

          io.log(`registering ${HEADLESS_TOOL} failed: ${error instanceof Error ? error.message : String(error)}`);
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
