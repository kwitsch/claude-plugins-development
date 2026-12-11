import { randomUUID } from "node:crypto";
import { realpathSync, statSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { CANCELLED, runInCall } from "../shared/core/call-context.js";
import { debugLine } from "../shared/core/debug.js";
import type { HookResult, Json, PostToolUseHookInput } from "../shared/core/hook-types.js";
import { capSet, MAX_CONTEXT_CHARS } from "../shared/core/limits.js";
import { truncate } from "../shared/core/report-text.js";
import { HOOK_TIMEOUT_MS } from "../shared/core/timeouts.js";
import { POOL_AGENT } from "../shared/edits/pool.js";
import { journal, ownerOf } from "../shared/edits/records.js";
import { isHeadless, settleWaitMs } from "../shared/edits/settle-wait.js";
import { blocked, markBlocked, stopAlreadyBlocked } from "../shared/edits/stop-gate.js";
import { activeAgents, endSubagent, markActive, refreshActive, SUBAGENT_IDLE_MS } from "../shared/edits/subagents.js";
import { editedHandler } from "../shared/handlers/edit-handlers.js";
import { fileChangedHandler } from "../shared/handlers/file-changed.js";
import { sweepHandler } from "../shared/handlers/sweep.js";

/** Longest hold of a keyed `next_report` (the mod's wake poll), in ms; a larger or missing `wait_ms` is clamped to it. */
export const WAKE_WAIT_MS = 25_000;

/** Arguments of every tool: the hook input plus the mod's `key` and `next_report`'s `wait_ms`; every field is checked before use. */
export type ToolArgs = PostToolUseHookInput & { key?: unknown; wait_ms?: unknown };

/** A tool's answer object (the call's `structuredContent`). */
export type Answer = Record<string, Json | undefined>;

const EMPTY_AS_ABSENT = ["agent_id", "scratchpad_dir", "file_path", "event", "key"] as const satisfies ReadonlyArray<keyof ToolArgs>;

const mainOwner = (session: unknown) => ownerOf({ cwd: "", session_id: session });
const inline = () => settleWaitMs(0, 0) === 0;

function agentIds(a: ToolArgs) {
  return typeof a.session_id === "string" && a.session_id !== "" && typeof a.agent_id === "string" && a.agent_id !== "" ? { session: a.session_id, agent: a.agent_id } : undefined;
}

function endAgent(a: ToolArgs) {
  const ids = agentIds(a);

  if (ids) {
    endSubagent(ids.session, ids.agent);
  }
}

function subagent_started(raw: ToolArgs) {
  let a: ToolArgs | undefined;

  try {
    a = normalise(raw);
  } catch (error) {
    debugLine("reading the SubagentStart input", error);
  }

  const ids = a && agentIds(a);

  if (ids) {
    markActive(ids.session, ids.agent);
  }

  return {};
}

function normalise(raw: ToolArgs) {
  const a: ToolArgs = { ...raw };

  for (const k of EMPTY_AS_ABSENT) {
    if (a[k] === "") {
      Reflect.deleteProperty(a, k);
    }
  }

  a.stop_hook_active = raw.stop_hook_active === true || raw.stop_hook_active === "true";

  return a;
}

/**
 * Creates the six tool handlers with their shared state.
 *
 * @remarks
 * A FileChanged event names no agent: while a subagent of the session is active (`subagent_started`), `file_changed`
 * substitutes `POOL_AGENT`, so the record is journaled under the session's pool and not linted. `stop` gives the pool
 * (`sweepHandler(a, true)`) to the SubagentStop of the only known active agent, or to the main Stop when no subagent is
 * live (an active agent idle for `SUBAGENT_IDLE_MS` is not live), and never to an unknown agent (internal agents fire SubagentStop without a start). A blocking SubagentStop
 * keeps the agent active (it keeps working on the findings); every other exit (pass-through, abort, no findings, error)
 * ends it; a SubagentStop after a block sweeps again when the agent has new records and may block again. The active set and the pool decision are read before the first `await`, so a SubagentStart arriving during
 * the sweep keeps its own entry and the pool is never claimed for an agent that started after the decision.
 *
 * @returns `file_edited`, `next_report` (called by the mod, keyed), `stop`, `file_changed`, `prompt_submitted`, `subagent_started` (called by `mcp_tool` hooks) and `closeAll` (stdin closed: abort every detached run, release every waiter; the linter groups of awaited runs die with the process, see `installSignalHandler`).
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

  function gate(a: ToolArgs) {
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

  function acceptCwd(cwd: unknown) {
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

  function learn(a: ToolArgs) {
    acceptCwd(a.cwd);

    if (typeof a.session_id === "string" && a.session_id && typeof a.scratchpad_dir === "string") {
      capSet(scratchpads, a.session_id, a.scratchpad_dir);
    }
  }

  function deliver(owner: string, text: string | undefined) {
    if (!text) {
      return;
    }

    capSet(outbox, seq++, { owner, text });

    waiters.get(owner)?.({ state: "ready" });
  }

  const pending = (owner: string) => [...outbox.values()].some((o) => o.owner === owner);

  function drain(owner: string) {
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

  function run(fn: () => Promise<HookResult>, signal?: AbortSignal) {
    const c = new AbortController();
    const onAbort = () => c.abort(CANCELLED);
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

  async function lintInto(owner: string, fn: () => Promise<HookResult>, signal: AbortSignal) {
    if (inline()) {
      deliver(owner, await run(fn, signal));
    } else {
      void run(fn).then((t) => deliver(owner, t), (error: unknown) => {
        debugLine("a background lint", error);
      });
    }
  }

  async function file_edited(raw: ToolArgs, signal: AbortSignal) {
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

      if (typeof a.agent_id === "string") {
        refreshActive(String(a.session_id), a.agent_id);
      }

      const owner = ownerOf(a);

      await lintInto(owner, () => editedHandler(a), signal);

      const main = mainOwner(a.session_id);

      return a.agent_id === undefined && pending(main) ? { context: drain(main) } : {};
    } catch {
      return {};
    }
  }

  async function next_report(raw: ToolArgs, signal: AbortSignal) {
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

        const onAbort = () => done({ state: "busy" });
        const timer = setTimeout(() => done({ state: "timeout" }), wait);

        signal.addEventListener("abort", onAbort, { once: true });

        waiters.set(owner, done);
      });
    } catch {
      return { state: "busy" };
    }
  }

  async function stop(raw: ToolArgs, signal: AbortSignal) {
    try {
      const a = normalise(raw);

      learn(a);

      const owner = ownerOf(a);
      const agent = typeof a.agent_id === "string" ? a.agent_id : undefined;
      const ids = activeAgents(a.session_id);
      const live = activeAgents(a.session_id, SUBAGENT_IDLE_MS);
      const withPool = agent === undefined ? live.length === 0 : ids.includes(agent) && live.every((id) => id === agent);

      if (stopAlreadyBlocked(a)) {
        if (agent === undefined || ![...journal.keys()].some((n) => n.endsWith(`-${owner}.json`))) {
          endAgent(a);

          return {};
        }

        blocked.delete(owner);
      }

      const swept = await run(() => sweepHandler(a, withPool), signal);

      if (signal.aborted) {
        endAgent(a);

        return {};
      }

      const reason = [drain(owner), swept].filter(Boolean).join("\n\n");

      if (!reason) {
        endAgent(a);

        return {};
      }

      markBlocked(owner);

      return { decision: "block", reason };
    } catch {
      endAgent(raw);

      return {};
    }
  }

  async function file_changed(raw: ToolArgs, signal: AbortSignal) {
    try {
      const a = normalise(raw);

      learn(a);

      if (a.agent_id === undefined && activeAgents(a.session_id).length > 0) {
        a.agent_id = POOL_AGENT;
      }

      await lintInto(ownerOf(a), () => fileChangedHandler(a), signal);
    } catch (error) {
      debugLine("the FileChanged lint", error);
    }

    return {};
  }

  function prompt_submitted(raw: ToolArgs) {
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

  function closeAll() {
    for (const c of jobs) {
      c.abort(CANCELLED);
    }

    for (const w of waiters.values()) {
      w({ state: "busy" });
    }
  }

  return { file_edited, next_report, stop, file_changed, prompt_submitted, subagent_started, closeAll };
}
