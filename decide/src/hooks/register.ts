import type { EngineInterface, On } from "claude-code";
import { baseName, PANE_ID, PANE_MAX_BYTES, paneMarkdown, parseHeadlessInput, parsePaneInput, utf8Bytes } from "./inputs.js";
import { MODE_TOOL, modeOf, routeSkill, SKILLS_SERVER } from "./skill-mode.js";
import type { SkillMode } from "./skill-mode.js";
import { ASK_DENY, cut, HEADLESS_ON_LINE, nextStep, PANE_DESCRIPTION, PUSH_MAX, pushDelivered } from "./turn-end.js";

declare module "claude-code" {
  interface PluginState {
    decide: { headless: boolean };
  }
}

type ToolSpec = Parameters<EngineInterface["tool"]["register"]>[0];

const HEADLESS_TOOL = "headless";

const PANE_TOOL = "pane";

const ASK_TOOL = "AskUserQuestion";

const PUSH_TOOL = "PushNotification";

const SKILL_TOOL = "Skill";

const NOTIFY_TITLE = "decide";

const DECIDER_AGENT = "decide:decider";

const PANE_DRAW_MAX = 100_000;

const REGISTER_WAIT_MS = 1000;

const RETRY_BASE_MS = 5000;

const MAX_RETRY_MS = 300_000;

const MCP_WAIT_MS = 2000;

const HEADLESS_SPEC: ToolSpec = {
  name: HEADLESS_TOOL,
  description: "Turns decide's headless mode on or off for this session, or reports it. Headless: open questions are decided by the advisor or a decider agent instead of the user.",
  isDeferred: true,
  inputSchema: {
    type: "object",
    properties: { mode: { type: "string", enum: ["on", "off", "status"], description: "on, off, or status to report the mode." } },
    required: ["mode"],
  },
};

const PANE_SPEC: ToolSpec = {
  name: PANE_TOOL,
  description: PANE_DESCRIPTION,
  isDeferred: true,
  inputSchema: {
    type: "object",
    properties: {
      action: { type: "string", enum: ["open", "close"], description: "open shows the file, close hides the pane." },
      path: { type: "string", description: "Absolute path of a .md file; required for open." },
    },
    required: ["action"],
  },
};

type RegState = {
  names: Set<string>;
  registered: boolean;
  pending: Promise<void> | undefined;
  logged: boolean;
  failures: number;
  retryAt: number;
};

type Memory = {
  pendingOwn: boolean;
  switchedOn: boolean;
  followUps: number;
  escalated: Array<string>;
  paneText: string | undefined;
  paneTitle: string | undefined;
};

function freshState(full: string) {
  return { names: new Set([full]), registered: false, pending: undefined, logged: false, failures: 0, retryAt: 0 };
}

function resetMemory(mem: Memory) {
  mem.pendingOwn = false;
  mem.switchedOn = false;
  mem.followUps = 0;
  mem.escalated = [];
  mem.paneText = undefined;
  mem.paneTitle = undefined;
}

type Run = { batch: boolean };

type Sync = { server: string | undefined; logged: boolean };

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function log($: EngineInterface, text: string) {
  try {
    // oxlint-disable-next-line landmines/no-silent-catch -- a failed log line must not fail the hook
    void Promise.resolve($.ui.log(text)).catch(() => undefined);
  } catch {}
}

async function within<T, L>($: EngineInterface, ms: number, p: Promise<T>, late: L) {
  let timer: { cancel(): void } | undefined;

  try {
    return await Promise.race([
      p,
      new Promise<L>((resolve) => {
        timer = $.clock.after(ms, () => resolve(late));
      }),
    ]);
  } finally {
    timer?.cancel();
  }
}

async function ensureTool($: EngineInterface, st: RegState, spec: ToolSpec, ms: number) {
  try {
    const now = Date.now();

    if (st.retryAt - now > MAX_RETRY_MS) {
      st.retryAt = 0;
    }

    if (!st.registered && st.pending === undefined && st.retryAt <= now) {
      st.pending = $.tool
        .register(spec)
        .then((r) => {
          if (typeof r?.tool === "string" && r.tool.startsWith("mcp__") && r.tool.endsWith(`__${spec.name}`)) {
            st.names.add(r.tool);
          }

          st.registered = true;
          st.failures = 0;
        })
        .catch((error: unknown) => {
          const n = ++st.failures;

          st.retryAt = Date.now() + (n === 1 ? 0 : Math.min(MAX_RETRY_MS, RETRY_BASE_MS * 2 ** (n - 2)));

          if (st.logged) {
            return;
          }

          st.logged = true;

          log($, `registering ${spec.name} failed: ${messageOf(error)}`);
        })
        .finally(() => {
          st.pending = undefined;
        });
    }

    if (st.pending !== undefined) {
      await within($, ms, st.pending, undefined);
    }
  } catch {}
}

async function isHeadless($: EngineInterface, run: Run) {
  if (run.batch) {
    return true;
  }

  try {
    return (await $.state.get({ plugin: "decide", key: "headless" })).value === true;
  } catch (error) {
    log($, `reading the headless flag failed, headless counts as off: ${messageOf(error)}`);

    return false;
  }
}

async function reportMode($: EngineInterface, sync: Sync, mode: SkillMode) {
  try {
    if (sync.server === undefined) {
      const c = await within($, MCP_WAIT_MS, $.mcp.connect(SKILLS_SERVER), { isConnected: false, message: "connecting timed out" } as const);

      if (!c.isConnected) {
        throw new Error(c.message);
      }

      sync.server = c.server;
    }

    const r = await within($, MCP_WAIT_MS, $.mcp.call(sync.server, MODE_TOOL, { mode }), { isError: true, content: [{ type: "text", text: "the call timed out" }] });

    if (r.isError) {
      throw new Error(r.content.map((b) => b.text ?? "").join(" ") || "tool error");
    }
  } catch (error) {
    // WARNING: forget the server name, so the next report connects again (a restarted server starts interactive).
    sync.server = undefined;

    if (!sync.logged) {
      sync.logged = true;

      log($, `reporting the mode to ${SKILLS_SERVER} failed: ${cut(messageOf(error), PUSH_MAX)}`);
    }
  }
}

async function notify($: EngineInterface, text: string) {
  let why: string;

  try {
    const r = await $.tool.call({ tool: PUSH_TOOL, message: text });

    if (pushDelivered(r)) {
      return;
    }

    why = r.deny ?? (r.isError === true ? "tool error" : (r.result?.disabledReason ?? "unsent"));
  } catch (error) {
    why = messageOf(error);
  }

  log($, `${PUSH_TOOL} not sent (${cut(why, PUSH_MAX)}), notifying through ui.notify`);

  await $.ui.notify(text, { title: NOTIFY_TITLE });
}

async function answerHeadless($: EngineInterface, input: unknown, mem: Memory, run: Run, sync: Sync) {
  const parsed = parseHeadlessInput(input);

  if ("error" in parsed) {
    return { deny: `${HEADLESS_TOOL}: ${parsed.error}` };
  }

  let isOn: boolean;

  if (parsed.mode === "status") {
    isOn = await isHeadless($, run);
  } else {
    const value = parsed.mode === "on";

    await $.state.set({ plugin: "decide", key: "headless" }, value, { lasts: "transcript" });

    mem.switchedOn = value;

    isOn = value || run.batch;

    await reportMode($, sync, modeOf(isOn));
  }

  return { result: isOn ? `headless: on\n${HEADLESS_ON_LINE}` : "headless: off" };
}

async function answerPane($: EngineInterface, input: unknown, mem: Memory, run: Run) {
  const parsed = parsePaneInput(input);

  if ("error" in parsed) {
    return { deny: `${PANE_TOOL}: ${parsed.error}` };
  }

  if (parsed.action === "close") {
    await $.ui.close({ id: PANE_ID });

    mem.paneText = undefined;
    mem.paneTitle = undefined;

    return { result: "pane: closed" };
  }

  if (await isHeadless($, run)) {
    return { deny: "pane: headless mode is on, no side pane" };
  }

  const shown = JSON.stringify(parsed.path);

  const st = await $.fs.stat(parsed.path);

  if (st.isLink) {
    return { deny: `pane: ${shown} is a symbolic link` };
  }

  if (st.kind !== "file") {
    return { deny: `pane: ${shown} is not a file` };
  }

  if (st.size > PANE_MAX_BYTES) {
    return { deny: `pane: ${shown} is over the ${PANE_MAX_BYTES}-byte cap` };
  }

  // WARNING: the file can grow or be replaced after the stat: the read itself is bounded, and a byte past the cap refuses it.
  const text = await $.fs.read(parsed.path, { length: PANE_MAX_BYTES + 1 });

  if (utf8Bytes(text) > PANE_MAX_BYTES) {
    return { deny: `pane: ${shown} is over the ${PANE_MAX_BYTES}-byte cap` };
  }

  mem.paneText = paneMarkdown(text, PANE_DRAW_MAX);
  mem.paneTitle = baseName(parsed.path);

  let r: Awaited<ReturnType<EngineInterface["ui"]["open"]>>;

  try {
    r = await $.ui.open({ id: PANE_ID, title: mem.paneTitle });
  } catch (error) {
    mem.paneText = undefined;
    mem.paneTitle = undefined;

    throw error;
  }

  $.ui.invalidate("ui.render");

  return { result: r.isPlaced ? "pane: opened" : `pane: not shown (${r.reason})` };
}

/**
 * Registers the module's hooks.
 *
 * @param on - The engine's hook registrar.
 */
export function register(on: On) {
  const headlessSt = freshState(`mcp__decide__${HEADLESS_TOOL}`);
  const paneSt = freshState(`mcp__decide__${PANE_TOOL}`);
  const mem: Memory = { pendingOwn: false, switchedOn: false, followUps: 0, escalated: [], paneText: undefined, paneTitle: undefined };
  const run: Run = { batch: false };
  const sync: Sync = { server: undefined, logged: false };

  on("session.start", async function onSessionStart($, e, next) {
    resetMemory(mem);

    run.batch = e.isInteractive === false;

    sync.logged = false;

    await Promise.all([ensureTool($, headlessSt, HEADLESS_SPEC, 5 * REGISTER_WAIT_MS), ensureTool($, paneSt, PANE_SPEC, 5 * REGISTER_WAIT_MS)]);

    const r = await next(e);

    await reportMode($, sync, modeOf(await isHeadless($, run)));

    return r;
  });

  on("session.end", async function onSessionEnd($, e, next) {
    const paneOpen = mem.paneText !== undefined;

    resetMemory(mem);

    if (paneOpen) {
      try {
        await $.ui.close({ id: PANE_ID });
      } catch (error) {
        log($, `closing the pane failed: ${messageOf(error)}`);
      }
    }

    return next(e);
  });

  on("turn.start", async function onTurnStart($, e, next) {
    if (!headlessSt.registered || !paneSt.registered) {
      await Promise.all([
        headlessSt.registered ? undefined : ensureTool($, headlessSt, HEADLESS_SPEC, 0),
        paneSt.registered ? undefined : ensureTool($, paneSt, PANE_SPEC, 0),
      ]);
    }

    if (e.agentId === undefined) {
      if (mem.pendingOwn) {
        mem.pendingOwn = false;
      } else {
        mem.switchedOn = false;
        mem.followUps = 0;
        mem.escalated = [];
      }

      // WARNING: every main turn, not only on a change: /clear, /resume and a compaction change the flag with no hook a user-tier mod sees, and a restarted server starts interactive.
      await reportMode($, sync, modeOf(await isHeadless($, run)));
    }

    return next(e);
  });

  on("tool.call", { tool: [ASK_TOOL, SKILL_TOOL, `mcp__decide__${HEADLESS_TOOL}`, `mcp__decide__${PANE_TOOL}`] }, async function onToolCall($, e, next) {
    if (e.tool === SKILL_TOOL) {
      // WARNING: the mode is read at the call, never cached: the variant must follow a switch made earlier in the same turn.
      const target = routeSkill(e.skill, modeOf(await isHeadless($, run)));

      return target === undefined ? next(e) : next({ ...e, skill: target });
    }

    if (headlessSt.names.has(e.tool)) {
      try {
        if (!headlessSt.registered) {
          await ensureTool($, headlessSt, HEADLESS_SPEC, REGISTER_WAIT_MS);
        }

        return await answerHeadless($, e, mem, run, sync);
      } catch (error) {
        return { deny: `${HEADLESS_TOOL}: ${messageOf(error)}` };
      }
    }

    if (paneSt.names.has(e.tool)) {
      try {
        if (!paneSt.registered) {
          await ensureTool($, paneSt, PANE_SPEC, REGISTER_WAIT_MS);
        }

        return await answerPane($, e, mem, run);
      } catch (error) {
        return { deny: `${PANE_TOOL}: ${messageOf(error)}` };
      }
    }

    if (e.tool === ASK_TOOL && (await isHeadless($, run))) {
      return { deny: ASK_DENY };
    }

    return next(e);
  });

  on("agent.spawn", function onAgentSpawn(_$, e, next) {
    // WARNING: a background decider ends the skill's turn before its decision, and that turn end notifies "task finished".
    return e.subagentType === DECIDER_AGENT && e.background ? next({ ...e, background: false }) : next(e);
  });

  on("turn.complete", async function onTurnComplete($, e, next) {
    const r = await next(e);

    if (e.agentId !== undefined) {
      return r;
    }

    const switchedOn = mem.switchedOn;

    mem.switchedOn = false;

    if (mem.paneText !== undefined) {
      mem.paneText = undefined;
      mem.paneTitle = undefined;

      try {
        await $.ui.close({ id: PANE_ID });
      } catch (error) {
        log($, `closing the pane failed: ${messageOf(error)}`);
      }
    }

    try {
      const headless = await isHeadless($, run);

      const step = nextStep({ reason: e.reason, answer: e.answer, headless, switchedOn, followUps: mem.followUps, escalated: mem.escalated });

      if (step.kind === "notify") {
        await notify($, step.text);
      } else if (step.kind === "escalate" && !next.signal.aborted) {
        mem.pendingOwn = true;
        mem.followUps += 1;

        mem.escalated.push(step.question);

        // WARNING: not awaited, a default prompt.submit resolves only once the session is idle, after this hook.
        void $.prompt.submit({ text: step.text }).catch((error: unknown) => {
          mem.pendingOwn = false;

          log($, `the follow-up prompt failed: ${messageOf(error)}`);
        });
      }
    } catch (error) {
      log($, `turn end: ${messageOf(error)}`);
    }

    return r;
  });

  on("ui.render", { component: "Pane", requestId: PANE_ID }, function onRenderPane($, e, next) {
    const text = mem.paneText;

    if (text === undefined) {
      return next(e);
    }

    try {
      const { Markdown } = $.ui.resolve(e);

      return Markdown({ text });
    } catch {
      return next(e);
    }
  });
}
