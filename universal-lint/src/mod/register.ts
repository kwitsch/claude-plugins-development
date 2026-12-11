import type { EngineInterface, Register } from "claude-code";

/** The one prompt the idle wake submits; the findings themselves reach the model as `prompt_submitted` hook context. */
export const WAKE_TEXT = "universal-lint: files that changed while the session was idle have lint findings. They are attached to this message as hook context. Fix them, or say why not.";

type CallArgs = {
  session_id: string;
  wait_ms?: number;
  cwd?: string;
  agent_id?: string;
  tool_name?: string;
  tool_input?: { file_path?: string; content?: unknown };
  tool_response?: { structuredPatch?: unknown; originalFile?: unknown };
};

const MAX_KEYS = 5000;

type State = {
  server: string | undefined;
  keys: Map<string, string>;
  shakes: Map<string, Promise<unknown>>;
  headless: boolean | undefined;
  gen: number;
  waiting: boolean;
};

type Answer = {
  key?: unknown;
  headless?: unknown;
  context?: unknown;
  state?: unknown;
};

type ToolOutput = { content?: unknown; structuredPatch?: unknown; originalFile?: unknown };

function debug($: EngineInterface, text: string) {
  try {
    $.ui.log(text, { to: "debug" });
  } catch {
    return false;
  }

  return true;
}

function reason(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function isToolOutput(value: unknown): value is ToolOutput {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function callOnce($: EngineInterface, st: State, tool: string, args: CallArgs) {
  if (st.server === undefined) {
    const connected = await $.mcp.connect("lint");

    if (!connected.isConnected) {
      throw new Error(connected.message);
    }

    st.server = connected.server;
  }

  const r = await $.mcp.call(st.server, tool, { ...args, key: st.keys.get(String(args.session_id)) });

  const text = r?.content?.[0]?.text;

  if (r?.isError || typeof text !== "string") {
    throw new Error("no answer");
  }

  const answer: unknown = JSON.parse(text);

  const parsed: Answer = typeof answer === "object" && answer !== null ? answer : {};

  return parsed;
}

async function callKeyed($: EngineInterface, st: State, tool: string, args: CallArgs) {
  const sid = String(args.session_id);

  try {
    for (let round = 0; round < 2; round++) {
      const sent = st.keys.get(sid);

      const a = await callOnce($, st, tool, args);

      if (typeof a?.key !== "string") {
        if (st.keys.get(sid) !== sent && st.keys.has(sid)) {
          continue;
        }

        return a;
      }

      st.keys.delete(sid);

      st.keys.set(sid, a.key);

      for (const old of st.keys.keys()) {
        if (st.keys.size <= MAX_KEYS) {
          break;
        }

        st.keys.delete(old);
      }

      if (a.headless === true) {
        st.headless = true;
      } else if (st.headless === undefined && a.headless === false) {
        st.headless = false;
      }
    }

    return undefined;
  } catch (error) {
    debug($, `universal-lint: the server call ${tool} failed: ${reason(error)}`);

    st.server = undefined;

    return undefined;
  }
}

async function call($: EngineInterface, st: State, tool: string, args: CallArgs) {
  const sid = String(args.session_id);

  for (let first = st.shakes.get(sid); first && !st.keys.has(sid); first = st.shakes.get(sid)) {
    await first;
  }

  const run = callKeyed($, st, tool, args);

  if (!st.keys.has(sid)) {
    st.shakes.set(sid, run);

    void run.finally(() => st.shakes.get(sid) === run && st.shakes.delete(sid));
  }

  return run;
}

/**
 * Module entry point called by the engine.
 *
 * @param on - Registers a hook for an event.
 */
export const register: Register = (on) => {
  const st: State = { server: undefined, keys: new Map(), shakes: new Map(), headless: undefined, gen: 0, waiting: false };

  on("session.start", async function onSessionStart($, e, next) {
    st.gen++;

    st.waiting = false;
    st.server = undefined;
    st.headless = undefined;

    const r = await next(e);

    try {
      const ep = await $.env.get("CLAUDE_CODE_ENTRYPOINT");

      if (typeof ep === "string") {
        st.headless = ep.startsWith("sdk");
      }
    } catch (error) {
      debug($, `universal-lint: reading CLAUDE_CODE_ENTRYPOINT failed: ${reason(error)}`);
    }

    try {
      await call($, st, "next_report", { session_id: await $.session.id(), wait_ms: 0 });
    } catch (error) {
      debug($, `universal-lint: the session-start key call failed: ${reason(error)}`);
    }

    return r;
  });

  on("session.end", async function onSessionEnd(_$, e, next) {
    st.gen++;

    st.waiting = false;

    return next(e);
  });

  on("prompt.submit", async function onPrompt(_$, e, next) {
    st.gen++;

    st.waiting = false;

    return next(e);
  });

  on("tool.call", { tool: ["Write", "Edit"] }, async function onEdit($, e, next) {
    const r = await next(e);

    if (next.signal?.aborted || !r || r.deny !== undefined || r.isError) {
      return r;
    }

    try {
      const [cwd, session_id] = await Promise.all([$.session.cwd(), $.session.id()]);

      const output: ToolOutput = isToolOutput(r.result) ? r.result : {};
      const filePath = typeof e.file_path === "string" ? e.file_path : undefined;
      const content = typeof output.content === "string" ? output.content : e.tool === "Write" ? e.content : undefined;

      const a = await call($, st, "file_edited", {
        cwd,
        session_id,
        agent_id: e.agentId,
        tool_name: e.tool,
        tool_input: { file_path: filePath, content },
        tool_response: { structuredPatch: output.structuredPatch, originalFile: output.originalFile },
      });

      if (typeof a?.context === "string" && a.context !== "" && !next.signal?.aborted) {
        return { ...r, context: [...(r.context ?? []), a.context] };
      }
    } catch (error) {
      debug($, `universal-lint: the edit report failed: ${reason(error)}`);
    }

    return r;
  });

  on("turn.complete", async function onTurnComplete($, e, next) {
    const r = await next(e);

    if (!e.agentId && !st.waiting && st.headless === false) {
      st.waiting = true;

      const gen = st.gen;

      $.clock.after(0, () => {
        void (async () => {
          try {
            for (;;) {
              if (gen !== st.gen) {
                return;
              }

              const a = await call($, st, "next_report", { session_id: await $.session.id() });

              if (gen !== st.gen) {
                return;
              }

              if (a?.state === "ready") {
                await $.prompt.submit({ text: WAKE_TEXT });

                return;
              }

              if (a?.state !== "timeout") {
                return;
              }
            }
          } catch (error) {
            debug($, `universal-lint: the idle wake failed: ${reason(error)}`);
          } finally {
            if (gen === st.gen) {
              st.waiting = false;
            }
          }
        })();
      });
    }

    return r;
  });
};
