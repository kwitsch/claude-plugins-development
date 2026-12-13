import type { EngineInterface, On } from "claude-code";
import { watchBackground } from "./background.js";
import { ASK_DENY, HEADLESS_ON_LINE, HEADLESS_SPEC, HEADLESS_TOOL, parseHeadlessInput } from "./headless.js";
import { readJev } from "./jev/answer.js";
import type { JevAnswer } from "./jev/answer.js";
import { JEV_TOOL, ownJevCheck } from "./jev/request.js";
import type { JevInput } from "./jev/request.js";
import { DECIDER_WAIT_MS, JEV_PAUSE_MS, JEV_WAIT_MS, MODEL_TIMEOUT_MS, REGISTER_WAIT_MS } from "./limits.js";
import { freshMemory, resetMemory } from "./memory.js";
import type { Memory, Pending, Run } from "./memory.js";
import { PUSH_MAX, pushDelivered } from "./notices.js";
import { loadPaneFile, PANE_ID } from "./pane.js";
import { CONTINUE_PROMPT } from "./prompts.js";
import { ensureRegistered, freshRegState } from "./registration.js";
import type { RegState } from "./registration.js";
import { deciderAnswered } from "./steps/decide.js";
import type { TurnIo } from "./steps/io.js";
import { endTurn } from "./steps/turn-end.js";
import { readSubmit } from "./submit.js";
import { cut, messageOf } from "./text/chars.js";
import { syncWidget } from "./widget.js";

const ASK_TOOL = "AskUserQuestion";

const PUSH_TOOL = "PushNotification";

const NOTIFY_TITLE = "decide";

const DECIDER_AGENT = "decide:decider";

function log($: EngineInterface, text: string, to: "transcript" | "debug" = "transcript") {
  try {
    // WARNING: a hook's refusal of the line is dropped by the engine (2.1.345, `$.ui.log dropped`); only a synchronous throw lands below.
    $.ui.log(text, { to });
  } catch (error) {
    if (to === "transcript") {
      log($, `a log line failed (${messageOf(error)}): ${text}`, "debug");
    }
  }
}

const debug = ($: EngineInterface, text: string) => log($, text, "debug");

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
  } catch (error) {
    debug($, `registering the headless tool failed: ${messageOf(error)}`);
  }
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
    (error: unknown) => {
      debug($, `reading the task failed, judging without it: ${messageOf(error)}`);

      return "";
    },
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
  } catch (error) {
    debug($, `reading the advisorModel setting failed, skipping the advisor model: ${messageOf(error)}`);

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

function waitForDecider($: EngineInterface, mem: Memory, agentId: string, pending: Pending) {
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

async function listAgents($: EngineInterface) {
  try {
    return await $.agent.list();
  } catch (error) {
    debug($, `listing the agents failed, keeping every tracked agent: ${messageOf(error)}`);

    return undefined;
  }
}

function engineIo($: EngineInterface, mem: Memory, run: Run, signal: AbortSignal) {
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
    headless: async () => isHeadless($, run),
    agents: async () => listAgents($),
    waitForDecider: (agentId, pending) => waitForDecider($, mem, agentId, pending),
  } satisfies TurnIo;
}

function deciderDone($: EngineInterface, mem: Memory, run: Run, agentId: string, answer: string) {
  const p = mem.deciders.get(agentId);

  if (p !== undefined) {
    mem.deciders.delete(agentId);

    p.timer.cancel();

    deciderAnswered(engineIo($, mem, run, new AbortController().signal), p, answer);
  }
}

async function syncHeadlessWidget($: EngineInterface, mem: Memory, run: Run) {
  if (!run.batch) {
    await syncWidget(mem.widget, await isHeadless($, run), { send: (input) => $.tool.call(input), log: (text) => debug($, text) });
  }
}

async function answerHeadless($: EngineInterface, input: unknown, mem: Memory, run: Run, isBar: boolean) {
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

    mem.switchedOn = value && mem.bareSwitch && !isBar;

    isOn = value || run.batch;

    await syncHeadlessWidget($, mem, run);
  }

  return { result: isOn ? `headless: on\n${HEADLESS_ON_LINE}` : "headless: off" };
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

    const result = await next(e);

    await syncHeadlessWidget($, mem, run);

    return result;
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

    await syncHeadlessWidget($, mem, run);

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
    const read = readSubmit(e, mem.ownAgents);

    // WARNING: the finished decider's report is queued to the main conversation as a prompt: decide already handed its decisions back.
    if (read.ownAgent !== undefined) {
      mem.ownAgents.delete(read.ownAgent);

      return { drop: "decide: the decider agent's answer was handled by decide" };
    }

    mem.bareSwitch = read.bareSwitch;

    if (read.task !== undefined) {
      try {
        await $.state.set({ plugin: "decide", key: "task" }, read.task, { lasts: "transcript" });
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

        return await answerHeadless($, e, mem, run, next.origin?.plugin === "widget-space");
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
        await endTurn(engineIo($, mem, run, next.signal), mem, { reason: e.reason, answer: e.reason === "answer" ? e.answer : "" });
      } else if (mem.deciders.has(e.agentId)) {
        deciderDone($, mem, run, e.agentId, e.reason === "answer" ? e.answer : "");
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
    } catch (error) {
      debug($, `drawing the side pane failed: ${messageOf(error)}`);

      return next(e);
    }
  });
}
