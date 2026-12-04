import { randomUUID } from "node:crypto";
import { realpathSync, statSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { CANCELLED, capSet, editedHandler, fileChangedHandler, HOOK_TIMEOUT_MS, isHeadless, markBlocked, MAX_CONTEXT_CHARS, ownerOf, runInCall, settleWaitMs, stopAlreadyBlocked, sweepHandler, truncate } from "../hooks/lint-core.js";
import type { HookResult, PostToolUseHookInput } from "../hooks/lint-core.js";

/** Longest hold of a keyed `next_report` (the mod's wake poll), in ms; a larger or missing `wait_ms` is clamped to it. */
export const WAKE_WAIT_MS = 25_000;

/** Arguments of every tool: the hook input plus the mod's `key` and `next_report`'s `wait_ms`; every field is checked before use. */
export type ToolArgs = PostToolUseHookInput & { key?: unknown; wait_ms?: unknown };

/** A tool's answer object (the call's `structuredContent`). */
export type Answer = Record<string, unknown>;

const EMPTY_AS_ABSENT = ["agent_id", "scratchpad_dir", "file_path", "event", "key"];

/**
 * Creates the five tool handlers with their shared state.
 *
 * @returns `file_edited`, `next_report` (called by the mod, keyed), `stop`, `file_changed`, `prompt_submitted` (called by `mcp_tool` hooks) and `closeAll` (stdin closed: abort every detached run, release every waiter; the linter groups of awaited runs die with the process, see `installSignalHandler`).
 */
export function createHandlers() {
  const roots = new Map<string, true>();
  const scratchpads = new Map<string, string>();
  const keys = new Map<string, string>();
  const outbox = new Map<number, { owner: string; text: string }>();
  const waiters = new Map<string, (r: Answer) => void>();
  const jobs = new Set<AbortController>();
  let seq = 0;

  capSet(roots, process.cwd(), true);

  if (process.env.CLAUDE_PROJECT_DIR) {
    capSet(roots, process.env.CLAUDE_PROJECT_DIR, true);
  }

  const mainOwner = (session: unknown): string => ownerOf({ cwd: "", session_id: session });
  const inline = (): boolean => settleWaitMs(0, 0) === 0;

  function normalise(raw: ToolArgs): ToolArgs {
    const a: ToolArgs = { ...raw };

    for (const k of EMPTY_AS_ABSENT) {
      if (a[k] === "") {
        Reflect.deleteProperty(a, k);
      }
    }

    a.stop_hook_active = raw.stop_hook_active === true || raw.stop_hook_active === "true";

    return a;
  }

  function gate(a: ToolArgs): "ok" | "reject" | { key: string; headless: boolean } {
    if (typeof a.session_id !== "string" || a.session_id === "") {
      return "reject";
    }

    const known = keys.get(a.session_id);

    if (known === undefined) {
      const key = randomUUID();

      capSet(keys, a.session_id, key);

      return { key, headless: isHeadless() };
    }

    return a.key === known ? "ok" : "reject";
  }

  function acceptCwd(cwd: unknown): boolean {
    try {
      if (typeof cwd !== "string") {
        return false;
      }

      if (roots.has(cwd)) {
        return true;
      }

      if (!path.isAbsolute(cwd)) {
        return false;
      }

      const real = realpathSync(cwd);

      if (!statSync(real).isDirectory() || path.parse(real).root === real) {
        return false;
      }

      capSet(roots, cwd, true);

      return true;
    } catch {
      return false;
    }
  }

  function learn(a: ToolArgs): void {
    acceptCwd(a.cwd);

    if (typeof a.session_id === "string" && a.session_id && typeof a.scratchpad_dir === "string") {
      capSet(scratchpads, a.session_id, a.scratchpad_dir);
    }
  }

  function deliver(owner: string, text: string | undefined): void {
    if (!text) {
      return;
    }

    capSet(outbox, seq++, { owner, text });

    waiters.get(owner)?.({ state: "ready" });
  }

  const pending = (owner: string): boolean => [...outbox.values()].some((o) => o.owner === owner);

  function drain(owner: string): string {
    const texts: Array<string> = [];
    let length = 0;

    for (const [n, o] of outbox) {
      if (o.owner !== owner) {
        continue;
      }

      if (texts.length > 0 && length + o.text.length > MAX_CONTEXT_CHARS) {
        break;
      }

      texts.push(o.text);

      length += o.text.length + 2;

      outbox.delete(n);
    }

    return truncate(texts.join("\n\n"));
  }

  function run(fn: () => Promise<HookResult>, signal?: AbortSignal): Promise<string | undefined> {
    const c = new AbortController();
    const onAbort = (): void => c.abort(CANCELLED);
    const timer = setTimeout(() => c.abort("deadline"), HOOK_TIMEOUT_MS);

    if (signal) {
      signal.addEventListener("abort", onAbort, { once: true });
    } else {
      jobs.add(c);
    }

    return runInCall(c.signal, fn).then((r) => r.hookSpecificOutput?.additionalContext).finally(() => {
      clearTimeout(timer);

      signal?.removeEventListener("abort", onAbort);

      jobs.delete(c);
    });
  }

  async function lintInto(owner: string, fn: () => Promise<HookResult>, signal: AbortSignal): Promise<void> {
    if (inline()) {
      deliver(owner, await run(fn, signal));
    } else {
      // oxlint-disable-next-line landmines/no-silent-catch -- fail open: this background step is best effort
      void run(fn).then((t) => deliver(owner, t), () => {});
    }
  }

  async function file_edited(raw: ToolArgs, signal: AbortSignal): Promise<Answer> {
    try {
      const a = normalise(raw);
      const g = gate(a);

      if (g === "reject") {
        return {};
      }

      if (g !== "ok") {
        return g;
      }

      if (!acceptCwd(a.cwd)) {
        return {};
      }

      Reflect.deleteProperty(a, "key");

      const sp = scratchpads.get(String(a.session_id));

      if (sp === undefined) {
        Reflect.deleteProperty(a, "scratchpad_dir");
      } else {
        a.scratchpad_dir = sp;
      }

      const owner = ownerOf(a);

      await lintInto(owner, () => editedHandler(a), signal);

      const main = mainOwner(a.session_id);

      return a.agent_id === undefined && pending(main) ? { context: drain(main) } : {};
    } catch {
      return {};
    }
  }

  async function next_report(raw: ToolArgs, signal: AbortSignal): Promise<Answer> {
    try {
      const a = normalise(raw);
      const g = gate(a);

      if (g === "reject") {
        return { state: "busy" };
      }

      if (g !== "ok") {
        return g;
      }

      const owner = mainOwner(a.session_id);

      if (pending(owner)) {
        return { state: "ready" };
      }

      const wait = Math.min(Math.max(typeof a.wait_ms === "number" && Number.isFinite(a.wait_ms) ? a.wait_ms : WAKE_WAIT_MS, 0), WAKE_WAIT_MS);

      if (wait === 0) {
        return { state: "timeout" };
      }

      if (isHeadless()) {
        return { state: "busy" };
      }

      waiters.get(owner)?.({ state: "busy" });

      return await new Promise<Answer>((resolve) => {
        const done = (r: Answer): void => {
          clearTimeout(timer);

          signal.removeEventListener("abort", onAbort);

          if (waiters.get(owner) === done) {
            waiters.delete(owner);
          }

          resolve(r);
        };

        const onAbort = (): void => done({ state: "busy" });
        const timer = setTimeout(() => done({ state: "timeout" }), wait);

        signal.addEventListener("abort", onAbort, { once: true });

        waiters.set(owner, done);
      });
    } catch {
      return { state: "busy" };
    }
  }

  async function stop(raw: ToolArgs, signal: AbortSignal): Promise<Answer> {
    try {
      const a = normalise(raw);

      learn(a);

      const owner = ownerOf(a);

      if (stopAlreadyBlocked(a)) {
        return {};
      }

      const swept = await run(() => sweepHandler(a), signal);

      if (signal.aborted) {
        return {};
      }

      const reason = [drain(owner), swept].filter(Boolean).join("\n\n");

      if (!reason) {
        return {};
      }

      markBlocked(owner);

      return { decision: "block", reason };
    } catch {
      return {};
    }
  }

  async function file_changed(raw: ToolArgs, signal: AbortSignal): Promise<Answer> {
    try {
      const a = normalise(raw);

      learn(a);

      const owner = mainOwner(a.session_id);

      await lintInto(owner, () => fileChangedHandler(a), signal);
    } catch {
    }

    return {};
  }

  function prompt_submitted(raw: ToolArgs): Answer {
    try {
      const a = normalise(raw);

      learn(a);

      const owner = mainOwner(a.session_id);

      waiters.get(owner)?.({ state: "busy" });

      return pending(owner) ? { hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext: drain(owner) } } : {};
    } catch {
      return {};
    }
  }

  function closeAll(): void {
    for (const c of jobs) {
      c.abort(CANCELLED);
    }

    // oxlint-disable-next-line unicorn/no-useless-spread -- snapshot: a called waiter deletes its own map entry
    for (const w of [...waiters.values()]) {
      w({ state: "busy" });
    }
  }

  return { file_edited, next_report, stop, file_changed, prompt_submitted, closeAll };
}
