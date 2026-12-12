import type { EngineInterface, On } from "claude-code";
import { CONTROL_SPEC, CONTROL_TOOL, ISSUES_BATCH_REFUSAL, OFF_ANSWER, onAnswer, parseControlInput } from "./control.js";
import { readRepo } from "./github/json.js";
import { freshMemory, resetMemory, restartMemory } from "./io.js";
import type { Io, Memory } from "./io.js";
import { readJev } from "./jev/answer.js";
import type { JevAnswer } from "./jev/answer.js";
import { JEV_TOOL, ownJevCheck } from "./jev/request.js";
import type { JevInput } from "./jev/request.js";
import { LIMITS } from "./limits.js";
import { PANE_ID, PANE_TITLE, statusLines } from "./pane.js";
import { ON_NOT_ASKED, typedIssuesCommand } from "./submit.js";
import { cut, messageOf } from "./text.js";
import { runTick } from "./tick.js";
import { toolsLine } from "./tools/state.js";

const TOOL = `mcp__github-issue-system__${CONTROL_TOOL}`;

type RunRequest = { timeoutMs: number; stdin?: string; cwd?: string };

type SpawnRequest = { argv: ReadonlyArray<string>; input: string; cwd?: string };

type RunInit = { stdin?: string; timeoutMs?: number; cwd?: string | undefined };

function debug($: EngineInterface, text: string) {
  try {
    $.ui.log(text, { to: "debug" });

    return true;
  } catch {
    return false;
  }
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

async function run($: EngineInterface, argv: ReadonlyArray<string>, init: RunInit = {}) {
  const timeoutMs = init.timeoutMs ?? LIMITS.CALL_TIMEOUT_MS;

  try {
    const request: RunRequest = { timeoutMs };

    if (init.stdin !== undefined) {
      request.stdin = init.stdin;
    }

    if (init.cwd !== undefined) {
      request.cwd = init.cwd;
    }

    const r = await $.process.run(argv, request);

    return { code: r.exitCode, stdout: r.stdout, stderr: r.stderr };
  } catch (error) {
    return { code: -1, stdout: "", stderr: messageOf(error) };
  }
}

async function review($: EngineInterface, argv: ReadonlyArray<string>, input: string, cwd: string | undefined) {
  const spawnRequest: SpawnRequest = { argv, input };

  if (cwd !== undefined) {
    spawnRequest.cwd = cwd;
  }

  const stream = $.process.spawn(spawnRequest);
  let timer: { cancel(): void } | undefined;

  const deadline = new Promise<"timeout">((resolve) => {
    timer = $.clock.after(LIMITS.REVIEW_TIMEOUT_MS, () => resolve("timeout"));
  });

  let stdout = "";
  let stderr = "";

  try {
    for (;;) {
      const piece = await Promise.race([stream.next(), deadline]);

      if (piece === "timeout") {
        // WARNING: leaving the loop is what kills the child; return() ends the stream without waiting for its next piece.
        void stream.return({ code: null, signal: "SIGTERM" }).then(undefined, (error: unknown) => debug($, `stopping the reviewer failed: ${messageOf(error)}`));

        return { error: `the reviewer ran over ${String(LIMITS.REVIEW_TIMEOUT_MS / 60_000)} min` };
      }

      if (piece.done === true) {
        return { stdout, code: piece.value.code, stderr };
      }

      if (piece.value.stream === "stdout" && stdout.length < LIMITS.REVIEW_OUTPUT_MAX) {
        stdout += piece.value.text;
      } else if (piece.value.stream === "stderr" && stderr.length < 4000) {
        stderr += piece.value.text;
      }
    }
  } catch (error) {
    return { error: messageOf(error) };
  } finally {
    timer?.cancel();
  }
}

async function send($: EngineInterface, sessionId: string, text: string) {
  try {
    const r = await $.session.send({ to: { sessionId }, text });

    return r.isDelivered ? { isDelivered: true as const } : { isDelivered: false as const, reason: r.reason };
  } catch (error) {
    return { isDelivered: false as const, reason: messageOf(error) };
  }
}

async function askJev($: EngineInterface, mem: Memory, input: JevInput, types: ReadonlyArray<JevAnswer["type"]>) {
  if ((await $.clock.now()) < mem.jevPausedUntil) {
    return undefined;
  }

  try {
    const r = await within($, LIMITS.JEV_WAIT_MS, $.tool.call({ ...input, tool: JEV_TOOL }), "timeout" as const);

    if (r === "timeout") {
      // WARNING: a hung backend would cost every rating JEV_WAIT_MS: pause jev and use the rule meanwhile.
      mem.jevPausedUntil = (await $.clock.now()) + LIMITS.JEV_PAUSE_MS;

      debug($, `jev-api timed out after ${String(LIMITS.JEV_WAIT_MS)} ms, rating by rule for ${String(LIMITS.JEV_PAUSE_MS / 1000)} s`);

      return undefined;
    }

    const read = readJev(r, types);

    if (read.answers === undefined) {
      debug($, `jev-api gave no usable answer: ${cut(read.error, 200)}`);
    }

    return read.answers;
  } catch (error) {
    debug($, `jev-api failed: ${cut(messageOf(error), 200)}`);

    return undefined;
  }
}

function engineIo($: EngineInterface, mem: Memory) {
  return {
    run: async (argv, init) => run($, argv, { ...init, cwd: mem.cwd }),
    review: async (argv, input) => review($, argv, input, mem.cwd),
    send: async (sessionId, text) => send($, sessionId, text),
    jev: async (input, types) => askJev($, mem, input, types),
    now: async () => $.clock.now(),
    log: (text) => {
      debug($, text);
    },
    draw: () => {
      try {
        $.ui.invalidate("ui.render");
      } catch (error) {
        debug($, `redrawing the pane failed: ${messageOf(error)}`);
      }
    },
  } satisfies Io;
}

async function tick($: EngineInterface, mem: Memory) {
  try {
    await runTick(engineIo($, mem), mem);
  } catch (error) {
    debug($, `tick failed: ${messageOf(error)}`);
  }
}

function stopTimer(mem: Memory) {
  mem.gen += 1;
  mem.ticking = false;

  mem.timerCancel?.();

  mem.timerCancel = undefined;
}

async function openPane($: EngineInterface, mem: Memory) {
  try {
    await $.ui.open({ id: PANE_ID, title: PANE_TITLE });

    mem.paneOpen = true;

    $.ui.invalidate("ui.render");
  } catch (error) {
    debug($, `the ticket pane did not open: ${messageOf(error)}`);
  }
}

async function closePane($: EngineInterface, mem: Memory) {
  if (!mem.paneOpen) {
    return;
  }

  mem.paneOpen = false;

  try {
    await $.ui.close({ id: PANE_ID });
  } catch (error) {
    debug($, `closing the ticket pane failed: ${messageOf(error)}`);
  }
}

async function resolveRepo($: EngineInterface, cwd: string) {
  const view = await run($, ["gh", "repo", "view", "--json", "nameWithOwner,url,defaultBranchRef"], { cwd });

  if (view.code !== 0) {
    return { error: `gh repo view failed: ${cut(view.stderr.trim(), 300)}` };
  }

  let json: unknown;

  try {
    json = JSON.parse(view.stdout);
  } catch {
    return { error: "gh repo view printed no JSON" };
  }

  const repo = readRepo(json);

  if (repo === undefined) {
    return { error: "gh repo view named no repository" };
  }

  const user = await run($, ["gh", "api", "user", "--jq", ".login"], { cwd });

  const viewer = user.stdout.trim();

  if (user.code !== 0 || viewer === "") {
    return { error: `gh api user failed: ${cut(user.stderr.trim(), 300)}` };
  }

  return { repo, viewer };
}

async function turnOn($: EngineInterface, mem: Memory) {
  if (!mem.interactive) {
    return { deny: ISSUES_BATCH_REFUSAL };
  }

  if (mem.timerCancel !== undefined && mem.repo !== undefined) {
    return { result: onAnswer(mem.repo.nameWithOwner) };
  }

  mem.gen += 1;

  const gen = mem.gen;

  if ((await $.clock.now()) - mem.askedOn > LIMITS.USER_ASK_MS) {
    return { deny: ON_NOT_ASKED };
  }

  mem.askedOn = Number.NEGATIVE_INFINITY;

  const cwd = await $.session.cwd();

  const found = await resolveRepo($, cwd);

  if (mem.gen !== gen) {
    return { deny: `${CONTROL_TOOL}: stopped or restarted while starting` };
  }

  if ("error" in found) {
    return { deny: `${CONTROL_TOOL}: ${found.error}` };
  }

  restartMemory(mem);

  mem.repo = found.repo;
  mem.viewer = found.viewer;
  mem.cwd = cwd;

  await openPane($, mem);

  if (mem.gen !== gen) {
    if (mem.timerCancel === undefined) {
      await closePane($, mem);
    }

    return { deny: `${CONTROL_TOOL}: stopped or restarted while starting` };
  }

  const timer = $.clock.every(LIMITS.TICK_MS, () => {
    void tick($, mem);
  });

  mem.timerCancel = () => {
    timer.cancel();
  };

  void tick($, mem);

  return { result: onAnswer(found.repo.nameWithOwner) };
}

async function registerTool($: EngineInterface, reg: { done: boolean }) {
  if (reg.done) {
    return;
  }

  try {
    await $.tool.register(CONTROL_SPEC);

    reg.done = true;
  } catch (error) {
    debug($, `registering the ${CONTROL_TOOL} tool failed: ${messageOf(error)}`);
  }
}

/**
 * Registers the module's hooks: the `issues` control tool, the 60 s orchestrator timer it starts, the jev permission
 * for the plugin's own calls and the ticket pane.
 *
 * @param on - The engine's hook registrar.
 */
export function register(on: On) {
  const mem: Memory = freshMemory();
  const reg = { done: false };

  on("session.start", async function onSessionStart($, e, next) {
    stopTimer(mem);

    resetMemory(mem);

    mem.interactive = e.isInteractive;

    await registerTool($, reg);

    return next(e);
  });

  on("session.end", async function onSessionEnd($, e, next) {
    stopTimer(mem);

    await closePane($, mem);

    resetMemory(mem);

    return next(e);
  });

  on("prompt.submit", async function onPromptSubmit($, e, next) {
    if (typedIssuesCommand(e)) {
      mem.askedOn = await $.clock.now();

      debug($, "the user typed the issues on command");
    }

    return next(e);
  });

  on("turn.start", async function onTurnStart($, e, next) {
    await registerTool($, reg);

    return next(e);
  });

  on("tool.check", { tool: JEV_TOOL }, async function onToolCheck(_$, e, next) {
    const base = await next(e);

    return ownJevCheck(next.origin?.plugin, base);
  });

  on("tool.call", { tool: TOOL }, async function onToolCall($, e) {
    const parsed = parseControlInput(e);

    if ("error" in parsed) {
      return { deny: `${CONTROL_TOOL}: ${parsed.error}` };
    }

    try {
      if (parsed.mode === "on") {
        return await turnOn($, mem);
      }

      if (parsed.mode === "off") {
        stopTimer(mem);

        await closePane($, mem);

        return { result: OFF_ANSWER };
      }

      return { result: `${toolsLine(mem.tools, await $.clock.now())}\n${statusLines(mem.rows)}` };
    } catch (error) {
      return { deny: `${CONTROL_TOOL}: ${messageOf(error)}` };
    }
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
      debug($, `drawing the ticket pane failed: ${messageOf(error)}`);

      return next(e);
    }
  });
}
