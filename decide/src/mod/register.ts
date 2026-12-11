import type { EngineInterface, On } from "claude-code";
import { dropEndedAgents, watchBackground } from "./background.js";
import { DECIDER_WAIT_MS, JEV_PAUSE_MS, JEV_WAIT_MS, MODEL_TIMEOUT_MS, REGISTER_WAIT_MS } from "./limits.js";
import { nextAction } from "./flow.js";
import { loadPaneFile, PANE_ID, parseHeadlessInput } from "./inputs.js";
import { freshMemory, resetMemory } from "./memory.js";
import type { Memory } from "./memory.js";
import { CONTINUE_PROMPT } from "./questions.js";
import { ensureRegistered, freshRegState, HEADLESS_SPEC, HEADLESS_TOOL } from "./tool-specs.js";
import type { RegState } from "./tool-specs.js";
import { ASK_DENY, cut, HEADLESS_ON_LINE, messageOf, PUSH_MAX, pushDelivered } from "./turn-end.js";
import { askUser, decideOpen, deciderAnswered, judge } from "./turn-flow.js";
import type { Io } from "./turn-flow.js";
import { JEV_TOOL, ownJevCheck, readJev } from "./verdict.js";
import type { JevAnswer, JevInput } from "./verdict.js";

declare module "claude-code" {
  interface PluginState {
    decide: { headless: boolean; task: string };
  }
}

const ASK_TOOL = "AskUserQuestion";

const PUSH_TOOL = "PushNotification";

const NOTIFY_TITLE = "decide";

const DECIDER_AGENT = "decide:decider";

const TASK_MAX = 20_000;

const BARE_SWITCH = /^\s*(?:on|off|status)?\s*$/i;

type Run = { batch: boolean };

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

async function ensureTool($: EngineInterface, st: RegState, ms: number) {
  try {
    await ensureRegistered(st, {
      register: async () => {
        await $.tool.register(HEADLESS_SPEC);
      },
      wait: async (p) => {
        await within($, ms, p, undefined);
      },
      log: (text) => log($, text),
    });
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

const readTask = async ($: EngineInterface) =>
  $.state.get({ plugin: "decide", key: "task" }).then(
    (r) => (typeof r.value === "string" ? r.value : ""),
    () => "",
  );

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

  try {
    await $.ui.notify(text, { title: NOTIFY_TITLE });
  } catch (error) {
    log($, `ui.notify failed: ${messageOf(error)}`);
  }
}

async function askJev($: EngineInterface, mem: Memory, input: JevInput, types: ReadonlyArray<JevAnswer["type"]>) {
  if (performance.now() < mem.jevPausedUntil) {
    return undefined;
  }

  try {
    const r = await within($, JEV_WAIT_MS, $.tool.call({ ...input, tool: JEV_TOOL }), "timeout" as const);

    if (r === "timeout") {
      // WARNING: a hung backend would cost every turn end JEV_WAIT_MS: pause jev and use the fallback meanwhile.
      mem.jevPausedUntil = performance.now() + JEV_PAUSE_MS;

      log($, `jev-api timed out after ${JEV_WAIT_MS} ms, judging without it for ${JEV_PAUSE_MS / 1000} s`);

      return undefined;
    }

    const read = readJev(r, types);

    if (read.answers === undefined) {
      log($, `jev-api gave no usable answer: ${cut(read.error, PUSH_MAX)}`);
    }

    return read.answers;
  } catch (error) {
    log($, `jev-api failed: ${cut(messageOf(error), PUSH_MAX)}`);

    return undefined;
  }
}

async function complete($: EngineInterface, model: string, prompt: string) {
  try {
    const r = await $.model.complete({ model, prompt, maxTokens: 1000, timeoutMs: MODEL_TIMEOUT_MS });

    return r.isAnswered ? r.text : undefined;
  } catch (error) {
    log($, `${model} gave no answer: ${cut(messageOf(error), PUSH_MAX)}`);

    return undefined;
  }
}

async function advisorModel($: EngineInterface) {
  try {
    const m = (await $.settings.read()).advisorModel;

    return typeof m === "string" && m.trim() !== "" ? m : undefined;
  } catch {
    return undefined;
  }
}

async function openPane($: EngineInterface, mem: Memory, path: string) {
  try {
    const file = await loadPaneFile({ stat: async (p) => $.fs.stat(p), read: async (p, o) => $.fs.read(p, o) }, path);

    if (file === undefined) {
      return false;
    }

    mem.paneText = file.text;

    await $.ui.open({ id: PANE_ID, title: file.title });

    $.ui.invalidate("ui.render");

    return true;
  } catch (error) {
    log($, `the side pane did not open: ${messageOf(error)}`);

    return false;
  }
}

async function closePane($: EngineInterface, mem: Memory) {
  if (mem.paneText === undefined) {
    return;
  }

  mem.paneText = undefined;

  try {
    await $.ui.close({ id: PANE_ID });
  } catch (error) {
    log($, `closing the pane failed: ${messageOf(error)}`);
  }
}

function submitOwn($: EngineInterface, mem: Memory, text: string, identity: string) {
  mem.pendingOwn = true;
  mem.followUps += 1;

  mem.handled.push(identity);

  // WARNING: not awaited, a default prompt.submit resolves only once the session is idle, after this hook.
  const undo = (why: string) => {
    const i = mem.handled.lastIndexOf(identity);

    mem.pendingOwn = false;
    mem.followUps = Math.max(0, mem.followUps - 1);

    if (i !== -1) {
      mem.handled.splice(i, 1);
    }

    log($, `the follow-up prompt failed: ${why}`);

    void notify($, `decide could not send its follow-up prompt (${cut(why, 100)}).`);
  };

  void $.prompt.submit({ text }).then(
    (r) => {
      if (r.drop !== undefined) {
        undo(r.drop);
      }
    },
    (error: unknown) => undo(messageOf(error)),
  );
}

async function spawnDecider($: EngineInterface, mem: Memory, prompt: string) {
  try {
    const r = await $.agent.spawn({ subagentType: DECIDER_AGENT, description: "Decide open questions for decide", prompt });

    if (r.deny === undefined && r.agentId !== undefined) {
      mem.ownAgents.add(r.agentId);

      return r.agentId;
    }

    log($, `the decider agent did not start: ${r.deny ?? "no agent id"}`);
  } catch (error) {
    log($, `the decider agent did not start: ${messageOf(error)}`);
  }

  return undefined;
}

function engineIo($: EngineInterface, mem: Memory, signal: AbortSignal) {
  return {
    log: (text) => log($, text),
    task: async () => readTask($),
    jev: async (input, types) => askJev($, mem, input, types),
    complete: async (model, prompt) => complete($, model, prompt),
    advisorModel: async () => advisorModel($),
    notify: async (text) => notify($, text),
    submit: (text, identity) => submitOwn($, mem, text, identity),
    ask: async (input) => $.agent.call({ tool: ASK_TOOL, input }),
    spawn: async (prompt) => spawnDecider($, mem, prompt),
    openPane: async (path) => openPane($, mem, path),
    closePane: async () => closePane($, mem),
    aborted: () => signal.aborted,
  } satisfies Io;
}

function deciderDone($: EngineInterface, mem: Memory, agentId: string, answer: string) {
  const p = mem.deciders.get(agentId);

  if (p !== undefined) {
    mem.deciders.delete(agentId);

    p.timer.cancel();

    deciderAnswered(engineIo($, mem, new AbortController().signal), p, answer);
  }
}

async function answerHeadless($: EngineInterface, input: unknown, mem: Memory, run: Run) {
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

    mem.switchedOn = value && mem.bareSwitch;

    isOn = value || run.batch;
  }

  return { result: isOn ? `headless: on\n${HEADLESS_ON_LINE}` : "headless: off" };
}

async function turnEnd($: EngineInterface, mem: Memory, run: Run, e: { reason: string; answer: string }, signal: AbortSignal) {
  const switchedOn = mem.switchedOn;

  mem.switchedOn = false;

  await closePane($, mem);

  // WARNING: background work (workflow, subagent, shell, monitor) running means the session waits on it and its notification starts the next turn: this turn end is no stop, so nothing is judged, notified or continued.
  if (e.reason === "answer" && mem.background.size > 0) {
    dropEndedAgents(mem.background, await $.agent.list().catch(() => undefined));

    if (mem.background.size > 0) {
      log($, `turn end: ${mem.background.size} background task(s) still running, waiting`);

      return;
    }
  }

  const io = engineIo($, mem, signal);

  const headless = await isHeadless($, run);

  const verdict = e.reason === "answer" ? await judge(io, e.answer) : undefined;

  const action = nextAction({ reason: e.reason, answer: e.answer, verdict, headless, switchedOn, followUps: mem.followUps, handled: mem.handled });

  if (action.kind === "notify") {
    await notify($, action.text);
  } else if (action.kind === "submit" && !signal.aborted) {
    submitOwn($, mem, action.text, action.identity);
  } else if (signal.aborted) {
    return;
  } else if (action.kind === "ask") {
    await askUser(io, e.answer, action.identity, action.excerpt);
  } else if (action.kind === "decide") {
    const started = await decideOpen(io, e.answer, action.identity, action.excerpt);

    if (started !== undefined) {
      const { agentId, pending } = started;

      mem.deciders.set(agentId, {
        ...pending,
        timer: $.clock.after(DECIDER_WAIT_MS, () => {
          if (mem.deciders.delete(agentId)) {
            log($, `the decider agent gave no answer within ${DECIDER_WAIT_MS / 1000} s, the model decides itself`);

            submitOwn($, mem, CONTINUE_PROMPT, pending.identity);
          }
        }),
      });
    }
  }
}

/**
 * Registers the module's hooks.
 *
 * @param on - The engine's hook registrar.
 */
export function register(on: On) {
  const headlessSt: RegState = freshRegState();
  const mem: Memory = freshMemory();
  const run: Run = { batch: false };

  watchBackground(on, () => mem.background);

  on("session.start", async function onSessionStart($, e, next) {
    resetMemory(mem);

    run.batch = e.isInteractive === false;

    await ensureTool($, headlessSt, 5 * REGISTER_WAIT_MS);

    return next(e);
  });

  on("session.end", async function onSessionEnd($, e, next) {
    await closePane($, mem);

    resetMemory(mem);

    return next(e);
  });

  on("turn.start", async function onTurnStart($, e, next) {
    if (!headlessSt.registered) {
      await ensureTool($, headlessSt, 0);
    }

    if (e.agentId === undefined) {
      if (mem.pendingOwn) {
        mem.pendingOwn = false;
      } else {
        mem.switchedOn = false;
        mem.followUps = 0;
        mem.handled = [];
      }
    }

    return next(e);
  });

  on("prompt.submit", async function onPromptSubmit($, e, next) {
    const own = [...mem.ownAgents].find((id) => e.text.includes(`from="${id}"`));
    // WARNING: read defensively: a prompt raised without an origin (the test kit's own submits) must not fail the hook.
    const origin: { kind?: string } = typeof e.origin === "object" ? e.origin : {};

    // WARNING: the finished decider's report is queued to the main conversation as a prompt: decide already handed its decisions back.
    if (own !== undefined && (origin.kind === "peer" || e.isMeta === true)) {
      mem.ownAgents.delete(own);

      return { drop: "decide: the decider agent's answer was handled by decide" };
    }

    const switchOnly = e.command?.name === "decide:headless" && BARE_SWITCH.test(e.command.args ?? "");
    const typed = ["composer", "sdk", "bridge", "slack-ping"].includes(origin.kind ?? "") && e.isMeta !== true;

    mem.bareSwitch = switchOnly;

    if (typed && !switchOnly && e.command?.args.trim() !== "" && e.text.trim() !== "") {
      try {
        await $.state.set({ plugin: "decide", key: "task" }, cut(e.text, TASK_MAX), { lasts: "transcript" });
      } catch (error) {
        log($, `storing the task failed: ${messageOf(error)}`);
      }
    }

    return next(e);
  });

  on("tool.check", { tool: JEV_TOOL }, async function onToolCheck(_$, e, next) {
    const base = await next(e);

    return ownJevCheck(next.origin?.plugin, base);
  });

  on("tool.call", { tool: [ASK_TOOL, `mcp__decide__${HEADLESS_TOOL}`] }, async function onToolCall($, e, next) {
    if (e.tool !== ASK_TOOL) {
      try {
        if (!headlessSt.registered) {
          await ensureTool($, headlessSt, REGISTER_WAIT_MS);
        }

        return await answerHeadless($, e, mem, run);
      } catch (error) {
        return { deny: `${HEADLESS_TOOL}: ${messageOf(error)}` };
      }
    }

    if (next.origin?.plugin !== "decide" && (await isHeadless($, run))) {
      return { deny: ASK_DENY };
    }

    return next(e);
  });

  on("turn.complete", async function onTurnComplete($, e, next) {
    const r = await next(e);

    try {
      if (e.agentId === undefined) {
        await turnEnd($, mem, run, { reason: e.reason, answer: e.reason === "answer" ? e.answer : "" }, next.signal);
      } else if (mem.deciders.has(e.agentId)) {
        deciderDone($, mem, e.agentId, e.reason === "answer" ? e.answer : "");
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
