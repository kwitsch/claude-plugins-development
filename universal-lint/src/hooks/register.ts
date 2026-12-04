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

/** The part of a `$.mcp.call` answer the mod reads: the JSON text of the first content item. */
type McpResult = { content?: Array<{ text?: unknown }>; isError?: unknown } | undefined;

/** The engine members the mod uses, typed structurally. */
type Engine = {
  /** MCP access: `connect` answers the full server name that `call` takes. */
  mcp: {
    /** Connects to the plugin's own server by its `.mcp.json` key; answers the full name (`plugin:<plugin>:<key>`) that `call` takes. */
    connect(key: string): Promise<{ isConnected: boolean; server: string }>;
    /** Calls a server tool; there is no timeout and a cancelled dispatch does not cancel the call, so the server enforces its own deadlines. */
    call(server: string, tool: string, args: CallArgs & { key?: string }): Promise<McpResult>;
  };
  /** The session id and the calling agent's cwd. */
  session: {
    /** The current session id; it changes on `/clear` while the same server process keeps running. */
    id(): Promise<string>;
    /** The cwd of the calling agent (the worktree after EnterWorktree, a subagent's own worktree), read per call. */
    cwd(): Promise<string>;
  };
  /** Environment variables of the Claude Code process. */
  env: {
    /** The value of a variable, or `undefined` when it is unset; a hook above can refuse the call. */
    get(name: string): Promise<string | undefined>;
  };
  /** Starts a turn in the idle session. */
  prompt: {
    /** Queues a prompt of this plugin that runs when the session is idle; it does not pass through this mod's own `prompt.submit` hook. */
    submit(input: { text: string }): Promise<void>;
  };
  /** Out-of-frame timers. */
  clock: {
    /** Runs `fn` once after `ms` outside any hook frame; the returned handle is not used. */
    after(ms: number, fn: () => void | Promise<void>): void;
  };
};

/** The `tool.call` event fields the mod reads. */
type ToolEvent = {
  /** The tool name (`Write` or `Edit` for this mod's matcher). */
  tool?: string;
  /** The path as the tool call gave it, absolute or relative to the agent's cwd. */
  file_path?: string;
  /** The written text as the model gave it, present for Write only: a PreToolUse `updatedInput` rewrite (universal-format) comes after it, so it is not what landed (`ToolOutcome` has that). */
  content?: string;
  /** The calling subagent's id; absent in the main conversation. */
  agentId?: string;
};

/** The `tool.call` result after `next`. */
type ToolOutcome = {
  /** The tool's own result: for Write and Edit the jsdiff `structuredPatch` array and the `originalFile` text before the change, for Write also the `content` that landed (after any PreToolUse `updatedInput` rewrite or permission-dialog edit; live 2.1.332). */
  result?: { structuredPatch?: unknown; originalFile?: unknown; content?: unknown };
  /** Extra text for the model that rides on the tool result; this mod appends the findings here. */
  context?: Array<string>;
  /** Set when a hook above refused the call. */
  deny?: unknown;
  /** Set when the tool itself failed. */
  isError?: unknown;
} | undefined;

/**
 * The rest of the hook chain.
 *
 * @typeParam E - The event.
 * @typeParam R - The event's result.
 */
type Next<E, R> = ((e: E) => Promise<R>) & { signal?: AbortSignal };

/**
 * A hook body.
 *
 * @typeParam E - The event.
 * @typeParam R - The event's result.
 */
type Hook<E, R> = ($: Engine, e: E, next: Next<E, R>) => Promise<R>;

/** The registration function the engine passes to {@link register}. */
type On = {
  (event: "tool.call", matcher: { tool: Array<string> }, hook: Hook<ToolEvent, ToolOutcome>): void;
  (event: "session.start" | "session.end" | "turn.complete" | "prompt.submit", hook: Hook<{ agentId?: string }, unknown>): void;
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

async function callOnce($: Engine, st: State, tool: string, args: CallArgs) {
  st.server ??= (await $.mcp.connect("lint")).server;

  const r = await $.mcp.call(st.server, tool, { ...args, key: st.keys.get(String(args.session_id)) });

  const text = r?.content?.[0]?.text;

  if (r?.isError || typeof text !== "string") {
    throw new Error("no answer");
  }

  const answer: unknown = JSON.parse(text);

  const parsed: Answer = typeof answer === "object" && answer !== null ? answer : {};

  return parsed;
}

async function callKeyed($: Engine, st: State, tool: string, args: CallArgs) {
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
  } catch {
    st.server = undefined;

    return undefined;
  }
}

async function call($: Engine, st: State, tool: string, args: CallArgs) {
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
export const register = (on: On) => {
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
    } catch {
    }

    try {
      await call($, st, "next_report", { session_id: await $.session.id(), wait_ms: 0 });
    } catch {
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

      const a = await call($, st, "file_edited", {
        cwd,
        session_id,
        agent_id: e.agentId,
        tool_name: e.tool,
        tool_input: { file_path: e.file_path, content: typeof r.result?.content === "string" ? r.result.content : e.content },
        tool_response: { structuredPatch: r.result?.structuredPatch, originalFile: r.result?.originalFile },
      });

      if (typeof a?.context === "string" && a.context !== "" && !next.signal?.aborted) {
        return { ...r, context: [...(r.context ?? []), a.context] };
      }
    } catch {
    }

    return r;
  });

  on("turn.complete", async function onTurnComplete($, e, next) {
    const r = await next(e);

    if (!e.agentId && !st.waiting && st.headless === false) {
      st.waiting = true;

      const gen = st.gen;

      $.clock.after(0, async function wake() {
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
        } catch {
        } finally {
          if (gen === st.gen) {
            st.waiting = false;
          }
        }
      });
    }

    return r;
  });
};
