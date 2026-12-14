import type { On } from "claude-code";
import { expect, mock, test } from "claude-code/testing";
import type { Engine } from "claude-code/testing";
import { INCIDENT } from "../../test/fixtures/incident.ts";
import { MAX_FOLLOW_UPS } from "./flow.ts";
import { ASK_DENY, HEADLESS_ON_LINE } from "./headless.ts";
import { JEV_TOOL } from "./jev/request.ts";
import { JEV_WAIT_MS } from "./limits.ts";
import { NOTICE } from "./notices.ts";
import { PANE_ID } from "./pane.ts";
import { answersPrompt, CONTINUE_PROMPT, decisionsPrompt } from "./prompts.ts";
import { HEADER } from "./questions/dialog.ts";
import { EXTRACT_MODEL } from "./steps/ask.ts";
import { WIDGET_TOOL } from "./widget.ts";

const HEADLESS_TOOL = "mcp__decide__headless";
const START = { cwd: "/proj", surface: "terminal" as const, isInteractive: true };
const PRINT_START = { cwd: "/proj", surface: null, isInteractive: false };
const PLAN = "/proj/docs/plan.md";
const INCIDENT_WITH_FILE = `${INCIDENT}\n\nThe plan is at ${PLAN}.`;
const INCIDENT_QUESTION = "Open decision for you: the server must ship the skills, but 2.1.341 does not list them. Which way to go:";
const OPTION_B = "Ship the two skills as";
const EARLY = "Migrated 5 of 12 plugins.\n\nI stopped here.";

const [ANSWERS_HEAD, , ANSWERS_TAIL] = answersPrompt([]).split("\n\n");
const [DECISIONS_HEAD, , DECISIONS_TAIL] = decisionsPrompt([]).split("\n\n");

type Notice = { text: string; title: unknown };

type Fixture = {
  jev?: Array<string>;
  ask?: "deny" | "esc" | Record<string, string>;
  models?: Record<string, Array<string>>;
  advisor?: string;
  spawn?: string;
  push?: "sent" | "unsent";
  stateReadFails?: boolean;
  files?: Record<string, string>;
  agents?: Array<{ id: string; status: "running" | "waiting" | "completed" }>;
  widgetDenials?: number;
};

function setup(on: On, fx: Fixture = {}) {
  const specs: Array<{ name: unknown; isDeferred: unknown }> = [];
  const submitted: Array<string> = [];
  const notified: Array<Notice> = [];
  const pushed: Array<unknown> = [];
  const jevInputs: Array<string> = [];
  const asked: Array<unknown> = [];
  const spawned: Array<{ subagentType: unknown; prompt: string }> = [];
  const models: Array<unknown> = [];
  const opened: Array<{ id: string; title: unknown }> = [];
  const closed: Array<string> = [];
  const writes: Array<{ value: unknown; lasts: unknown }> = [];
  const passed: Array<string> = [];
  const widgets: Array<{ label: unknown; checked: unknown; onChanged: unknown }> = [];
  const jev = [...(fx.jev ?? [])];
  const queued = Object.fromEntries(Object.entries(fx.models ?? {}).map(([k, v]) => [k, [...v]]));
  const files = fx.files ?? {};
  const clock = mock.clock(on);
  const hang = new Promise<never>(() => {});

  on("tool.register", async (_$, e) => {
    specs.push({ name: e.name, isDeferred: e.isDeferred });

    return { value: { tool: `mcp__decide__${String(e.name)}` } };
  });

  on("tool.call", (_$, e) => {
    if (e.tool === "PushNotification") {
      pushed.push(e.message);

      return { result: fx.push === "unsent" ? { message: String(e.message), disabledReason: "user_present" } : { message: String(e.message), pushSent: true } };
    }

    if (e.tool === WIDGET_TOOL) {
      widgets.push({ label: e["label"], checked: e["checked"], onChanged: e["onChanged"] });

      return widgets.length <= (fx.widgetDenials ?? 0) ? { deny: "widget-space is not registered yet" } : { result: "ok" };
    }

    if (e.tool === JEV_TOOL) {
      jevInputs.push(String(e["state"]));

      const next = jev.shift() ?? "deny";

      if (next === "hang") {
        return hang;
      }

      return next === "deny" ? { deny: `no tool named "${JEV_TOOL}" in this session` } : { result: [{ type: "text", text: next }], text: next };
    }

    passed.push(String(e.tool));

    return { result: "beneath" };
  });

  on("agent.call", (_$, e) => {
    asked.push(e.input);

    if (fx.ask === "esc") {
      return { deny: "$.ui.ask: no answer (The user doesn't want to proceed with this tool use.)" };
    }

    if (fx.ask === undefined || fx.ask === "deny") {
      return { value: { deny: "$.agent.call: that agent has no tool named \"AskUserQuestion\"" } };
    }

    return { value: { result: { questions: [], answers: fx.ask, annotations: {} }, text: "answered" } };
  });

  on("agent.spawn", (_$, e) => {
    spawned.push({ subagentType: e.subagentType, prompt: String(e.prompt) });

    if (fx.spawn === undefined || fx.spawn === "deny") {
      return { deny: "no such agent" };
    }

    return { model: "claude-opus", result: { agentId: fx.spawn } };
  });

  const usage = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };

  on("model.complete", (_$, e) => {
    models.push(e.model);

    const text = queued[String(e.model)]?.shift();

    return { value: text === undefined ? { isAnswered: false, reason: "aborted", usage } : { isAnswered: true, text, usage } };
  });

  on("settings.read", () => ({ value: fx.advisor === undefined ? {} : { advisorModel: fx.advisor } }));

  on("state.get", (_$, e, next) => (fx.stateReadFails === true ? { deny: "state store unavailable" } : next(e)));

  on("state.set", (_$, e, next) => {
    writes.push({ value: e.value, lasts: e.lasts });

    return next(e);
  });

  const logs: Array<string> = [];

  on("ui.log", (_$, e) => {
    logs.push(String(e.text));

    return { value: undefined };
  });

  on("session.start", async (_$, e) => ({ cwd: e.cwd }));

  on("session.end", (_$, e) => ({ sessionId: String(e.sessionId) }));

  on("turn.start", (_$, e) => ({ turnId: e.turnId }));

  on("turn.complete", () => ({ text: "" }));

  on("prompt.submit", (_$, e) => {
    submitted.push(String(e.text));

    return { text: String(e.text) };
  });

  on("ui.notify", (_$, e) => {
    notified.push({ text: String(e.text), title: e.title });

    return { value: { isSent: true, channel: "kitty" } };
  });

  on("ui.open", (_$, e) => {
    opened.push({ id: String(e.id), title: e.title });

    return { value: { isPlaced: true } };
  });

  on("ui.close", (_$, e) => {
    closed.push(String(e.id));

    return { value: undefined };
  });

  on("agent.list", () => ({
    value: (fx.agents ?? []).map((a) => ({ id: a.id, description: "d", type: "general-purpose", status: a.status, kind: "local_agent" as const, taskStatus: a.status === "completed" ? ("completed" as const) : ("running" as const), label: "d", startTime: 0, cwd: "/proj", tokenCount: 0, tokenSamples: [], hasRow: false, concurrent: 1, depth: 1 })),
  }));

  on("fs.stat", (_$, e) => {
    const f = files[String(e.path)];

    return f === undefined ? { deny: "ENOENT" } : { value: { kind: "file", size: f.length, mtimeMs: 0, isLink: false } };
  });

  on("fs.read", (_$, e) => {
    const f = files[String(e.path)];

    return f === undefined ? { deny: "ENOENT" } : { value: f };
  });

  return { specs, submitted, notified, pushed, jevInputs, asked, spawned, models, opened, closed, writes, passed, widgets, logs, clock };
}

type World = ReturnType<typeof setup>;

const STATES = ["done", "stopped_early", "open_decision", "blocked", "info"];

function verdict(state: string, para = "none", p = 0.9) {
  const probabilities = Object.fromEntries(STATES.map((s) => [s, s === state ? p : (1 - p) / 4]));

  const located = para === "none" ? { none: 0.95 } : { none: 0.05, [para]: 0.95 };

  return JSON.stringify([
    { type: "choice", confidence: p, choice: state, probabilities },
    { type: "choice", confidence: 0.9, choice: para, probabilities: located },
  ]);
}

const noul = (p: number) => JSON.stringify([{ type: "noul", noul: p }]);

const pick = (choice: string, top: number) => JSON.stringify([{ type: "choice", confidence: top, choice, probabilities: { o1: choice === "o1" ? top : 1 - top, o2: choice === "o2" ? top : 1 - top } }]);

const INCIDENT_PARA = "p4";

const answerOf = (value: unknown) => {
  const answer: { result?: string; deny?: string } = typeof value === "object" && value !== null ? value : {};

  return answer;
};

async function endTurn($: Engine, w: World, answer: string, extra: { agentId?: string } = {}) {
  await $.turn.complete({ turnId: "t", reason: "answer", answer, durationMs: 1, isAborted: false, ...extra });

  await w.clock.settle();
}

const ownTurn = ($: Engine) => $.turn.start({ text: "", turnId: "own" });

const userTurn = ($: Engine) => $.turn.start({ text: "Go on.", turnId: "user" });

const headless = async ($: Engine, mode: unknown) => answerOf(await $.tool.call({ tool: HEADLESS_TOOL, mode }));

test("session.start registers the headless tool, deferred", async ($, on) => {
  const w = setup(on);

  await $.session.start(START);

  expect(w.specs).toEqual([{ name: "headless", isDeferred: true }]);
});

test("headless off, jev judges done: the turn-done notification, nothing submitted", async ($, on) => {
  const w = setup(on, { jev: [verdict("done")] });

  await endTurn($, w, "All done.");

  expect(w.jevInputs.length).toBe(1);
  expect(w.pushed).toEqual([`${NOTICE.turnDone}All done.`]);
  expect(w.submitted).toEqual([]);
});

test("headless on, jev judges done: one finish notification", async ($, on) => {
  const w = setup(on, { jev: [verdict("done")] });

  await headless($, "on");

  await userTurn($);

  await endTurn($, w, "PR #1 is open.");

  expect(w.pushed).toEqual([`${NOTICE.taskDone}PR #1 is open.`]);
  expect(w.submitted).toEqual([]);
});

test("headless on, jev missing: the regex fallback finds nothing open and sends the not-confirmed notice", async ($, on) => {
  const w = setup(on, { jev: ["deny"] });

  await headless($, "on");

  await userTurn($);

  await endTurn($, w, "PR #1 is open.");

  expect(w.pushed).toEqual([`${NOTICE.unconfirmed}PR #1 is open.`]);
});

test("jev answering a wrong shape counts as missing: the fallback judges", async ($, on) => {
  const w = setup(on, { jev: ["[1, 2]"] });

  await endTurn($, w, "All done.");

  expect(w.pushed).toEqual([`${NOTICE.turnDone}All done.`]);
});

test("jev hanging: cut off after its wait, the fallback judges, and the next turn end skips jev during the pause", async ($, on) => {
  const w = setup(on, { jev: ["hang", verdict("done")] });

  await headless($, "on");

  await userTurn($);

  const ended = $.turn.complete({ turnId: "t", reason: "answer", answer: "PR #1 is open.", durationMs: 1, isAborted: false });

  await w.clock.advance(JEV_WAIT_MS);

  await ended;

  expect(w.pushed).toEqual([`${NOTICE.unconfirmed}PR #1 is open.`]);

  await userTurn($);

  await endTurn($, w, "PR #2 is open.");

  expect(w.jevInputs.length).toBe(1);
  expect(w.pushed).toEqual([`${NOTICE.unconfirmed}PR #1 is open.`, `${NOTICE.unconfirmed}PR #2 is open.`]);
});

test("the judge gets the stored task: the user's prompt, not decide's own prompt", async ($, on) => {
  const w = setup(on, { jev: [verdict("done"), verdict("done")] });

  await $.prompt.submit({ wait: false, text: "Fix the flaky test.", origin: { kind: "composer" } });

  await $.prompt.submit({ wait: false, text: CONTINUE_PROMPT, origin: { kind: "plugin", name: "decide" } });

  await endTurn($, w, "Fixed.");

  expect(w.jevInputs[0]?.startsWith("USER TASK:\nFix the flaky test.\n\n")).toBe(true);
});

test("a bare /decide:headless on does not replace the task; one with a task does", async ($, on) => {
  const w = setup(on, { jev: [verdict("done"), verdict("done")] });

  await $.prompt.submit({ wait: false, text: "Fix the flaky test.", origin: { kind: "composer" } });

  await $.prompt.submit({ wait: false, text: "/decide:headless on", command: { name: "decide:headless", args: "on" }, origin: { kind: "composer" } });

  await endTurn($, w, "Fixed.");

  await $.prompt.submit({ wait: false, text: "/decide:headless on and migrate the docs", command: { name: "decide:headless", args: "on and migrate the docs" }, origin: { kind: "sdk" } });

  await endTurn($, w, "Migrated.");

  expect(w.jevInputs[0]?.startsWith("USER TASK:\nFix the flaky test.\n\n")).toBe(true);
  expect(w.jevInputs[1]?.startsWith("USER TASK:\n/decide:headless on and migrate the docs\n\n")).toBe(true);
  expect(w.writes.filter((x) => typeof x.value === "string").map((x) => x.lasts)).toEqual(["transcript", "transcript"]);
});

test("headless off, the incident (no question mark): the real AskUserQuestion dialog with the plan in the side pane, the answer submitted", async ($, on) => {
  const w = setup(on, { jev: [verdict("open_decision", INCIDENT_PARA), noul(0.96)], ask: { [INCIDENT_QUESTION]: OPTION_B }, files: { [PLAN]: "# Plan" } });

  await endTurn($, w, INCIDENT_WITH_FILE);

  expect(w.asked.length).toBe(1);
  expect(w.asked[0]).toMatchObject({ questions: [{ question: INCIDENT_QUESTION, header: HEADER, multiSelect: false }] });
  expect(w.opened).toEqual([{ id: PANE_ID, title: "plan.md" }]);
  expect(w.closed).toEqual([PANE_ID]);
  expect(w.submitted.length).toBe(1);
  expect(w.submitted[0]?.startsWith(`${ANSWERS_HEAD}\n\n- ${INCIDENT_QUESTION}\n  -> ${OPTION_B}: Ship the two skills as normal plugin skills`)).toBe(true);
  expect(w.submitted[0]?.endsWith(ANSWERS_TAIL)).toBe(true);
  expect(w.pushed).toEqual([]);
});

test("headless off, the dialog dismissed: the pane closes and the open-question notification goes out, nothing submitted", async ($, on) => {
  const w = setup(on, { jev: [verdict("open_decision", INCIDENT_PARA), noul(0.96)], ask: "esc", files: { [PLAN]: "# Plan" } });

  await endTurn($, w, INCIDENT_WITH_FILE);

  expect(w.closed).toEqual([PANE_ID]);
  expect(w.submitted).toEqual([]);
  expect(w.pushed.length).toBe(1);
  expect(String(w.pushed[0]).startsWith(NOTICE.openQuestion)).toBe(true);
});

test("headless off, no options in the open paragraph and the extraction fails twice: notification, no dialog", async ($, on) => {
  const w = setup(on, { jev: [verdict("open_decision", "p1"), noul(0.9)], models: { [EXTRACT_MODEL]: ["no", "no"] } });

  await endTurn($, w, "Should I go on with the release?");

  expect(w.models).toEqual([EXTRACT_MODEL, EXTRACT_MODEL]);
  expect(w.asked).toEqual([]);
  expect(w.pushed).toEqual([`${NOTICE.openQuestion}Should I go on with the release?`]);
});

test("headless on, the incident: jev decides with a clear lead, no dialog, no pane, the decisions submitted", async ($, on) => {
  const w = setup(on, { jev: [verdict("open_decision", INCIDENT_PARA), noul(0.96), pick("o2", 0.95)], files: { [PLAN]: "# Plan" } });

  await headless($, "on");

  await userTurn($);

  await endTurn($, w, INCIDENT_WITH_FILE);

  expect(w.asked).toEqual([]);
  expect(w.opened).toEqual([]);
  expect(w.spawned).toEqual([]);
  expect(w.submitted.length).toBe(1);
  expect(w.submitted[0]?.startsWith(`${DECISIONS_HEAD}\n\n- ${INCIDENT_QUESTION}\n  -> ${OPTION_B}:`)).toBe(true);
  expect(w.submitted[0]?.includes("(decided by jev)")).toBe(true);
  expect(w.submitted[0]?.endsWith(DECISIONS_TAIL)).toBe(true);
  expect(w.pushed).toEqual([]);
});

test("headless on, jev unsure: the advisor model (advisorModel) decides", async ($, on) => {
  const w = setup(on, { jev: [verdict("open_decision", INCIDENT_PARA), noul(0.96), pick("o2", 0.6)], advisor: "fable", models: { fable: ["{\"answers\":[{\"id\":\"q1\",\"option\":\"o1\"}]}"] } });

  await headless($, "on");

  await userTurn($);

  await endTurn($, w, INCIDENT);

  expect(w.models).toEqual(["fable"]);
  expect(w.submitted[0]?.includes("(decided by advisor model)")).toBe(true);
  expect(w.spawned).toEqual([]);
});

test("headless on, no advisor model: the decider agent decides later, its hand-back prompt is dropped", async ($, on) => {
  const w = setup(on, { jev: [verdict("open_decision", INCIDENT_PARA), noul(0.96), pick("o2", 0.6)], spawn: "agent-7" });

  await headless($, "on");

  await userTurn($);

  await endTurn($, w, INCIDENT);

  expect(w.spawned.map((s) => s.subagentType)).toEqual(["decide:decider"]);
  expect(w.submitted).toEqual([]);
  expect(w.pushed).toEqual([]);

  await $.turn.complete({ turnId: "a", reason: "answer", answer: "[{\"id\":\"q1\",\"answer\":\"Check the server first\",\"reason\":\"r\"}]", durationMs: 1, isAborted: false, agentId: "agent-7" });

  await w.clock.settle();

  expect(w.submitted.length).toBe(1);
  expect(w.submitted[0]?.includes("-> Check the server first (decided by decider agent)")).toBe(true);

  await $.prompt.submit({ wait: false, text: "<agent-message from=\"agent-7\">\n[Subagent hand-back] …</agent-message>", origin: { kind: "peer" }, isMeta: true });

  expect(w.submitted.length).toBe(1);
});

test("another agent's hand-back is not dropped", async ($, on) => {
  const w = setup(on);

  await $.prompt.submit({ wait: false, text: "<agent-message from=\"other\">x</agent-message>", origin: { kind: "peer" }, isMeta: true });

  expect(w.submitted.length).toBe(1);
});

test("headless on, the decider agent does not start and nothing was decided: the continue prompt", async ($, on) => {
  const w = setup(on, { jev: [verdict("open_decision", INCIDENT_PARA), noul(0.96), pick("o2", 0.6)], spawn: "deny" });

  await headless($, "on");

  await userTurn($);

  await endTurn($, w, INCIDENT);

  expect(w.submitted).toEqual([CONTINUE_PROMPT]);
});

test("headless on, an early stop: the continue prompt, no notification", async ($, on) => {
  const w = setup(on, { jev: [verdict("stopped_early")] });

  await headless($, "on");

  await userTurn($);

  await endTurn($, w, EARLY);

  expect(w.submitted).toEqual([CONTINUE_PROMPT]);
  expect(w.pushed).toEqual([]);
});

test("headless off, an early stop: the stopped notification, nothing submitted", async ($, on) => {
  const w = setup(on, { jev: [verdict("stopped_early")] });

  await endTurn($, w, EARLY);

  expect(w.pushed).toEqual([`${NOTICE.stopped}I stopped here.`]);
  expect(w.submitted).toEqual([]);
});

test("headless on, the same early stop after decide's continue prompt stops the run with the stuck notice; a user turn resets it", async ($, on) => {
  const w = setup(on, { jev: [verdict("stopped_early"), verdict("stopped_early"), verdict("stopped_early")] });

  await headless($, "on");

  await userTurn($);

  await endTurn($, w, EARLY);

  await ownTurn($);

  await endTurn($, w, EARLY);

  expect(w.submitted).toEqual([CONTINUE_PROMPT]);
  expect(w.pushed).toEqual([`${NOTICE.headlessStuck}I stopped here.`]);

  await userTurn($);

  await endTurn($, w, EARLY);

  expect(w.submitted).toEqual([CONTINUE_PROMPT, CONTINUE_PROMPT]);
});

test("headless on, the runaway guard stops after MAX_FOLLOW_UPS own prompts and keeps the flag", { timeoutMs: 60_000 }, async ($, on) => {
  const w = setup(on, { jev: Array.from({ length: MAX_FOLLOW_UPS + 1 }, () => verdict("stopped_early")) });

  await headless($, "on");

  await userTurn($);

  for (let i = 0; i <= MAX_FOLLOW_UPS; i++) {
    await endTurn($, w, `Step ${i} failed, so I stopped.`);

    await ownTurn($);
  }

  expect(w.submitted.length).toBe(MAX_FOLLOW_UPS);
  expect(w.pushed).toEqual([`${NOTICE.headlessStuck}Step ${MAX_FOLLOW_UPS} failed, so I stopped.`]);

  expect(answerOf(await headless($, "status")).result?.startsWith("headless: on")).toBe(true);
});

test("the turn that switches headless on raises no finish notification, the next turn's end does", async ($, on) => {
  const w = setup(on, { jev: [verdict("done"), verdict("done")] });

  await $.prompt.submit({ wait: false, text: "/decide:headless on", command: { name: "decide:headless", args: "on" }, origin: { kind: "composer" } });

  await userTurn($);

  await headless($, "on");

  await endTurn($, w, "headless: on");

  expect(w.pushed).toEqual([]);

  await userTurn($);

  await endTurn($, w, "PR #1 is open.");

  expect(w.pushed).toEqual([`${NOTICE.taskDone}PR #1 is open.`]);
});

test("a headless switch sent together with a task does not silence the turn end", async ($, on) => {
  const w = setup(on, { jev: [verdict("done")] });

  await $.prompt.submit({ wait: false, text: "/decide:headless on and migrate the docs", command: { name: "decide:headless", args: "on and migrate the docs" }, origin: { kind: "composer" } });

  await userTurn($);

  await headless($, "on");

  await endTurn($, w, "Docs migrated.");

  expect(w.pushed).toEqual([`${NOTICE.taskDone}Docs migrated.`]);
});

test("claude -p (no stored flag) is headless: an open decision is decided, never asked, and AskUserQuestion is refused", async ($, on) => {
  const w = setup(on, { jev: [verdict("open_decision", INCIDENT_PARA), noul(0.96), pick("o1", 0.95)] });

  await $.session.start(PRINT_START);

  await userTurn($);

  await endTurn($, w, INCIDENT);

  expect(w.asked).toEqual([]);
  expect(w.submitted[0]?.startsWith(DECISIONS_HEAD)).toBe(true);

  expect(answerOf(await $.tool.call({ tool: "AskUserQuestion", questions: [] }))).toEqual({ deny: ASK_DENY });
});

test("claude -p: done by jev sends the finish notification; headless off still answers on", async ($, on) => {
  const w = setup(on, { jev: [verdict("done")] });

  await $.session.start(PRINT_START);

  await userTurn($);

  await endTurn($, w, "OK");

  expect(w.pushed).toEqual([`${NOTICE.taskDone}OK`]);

  expect(answerOf(await headless($, "off")).result).toBe(`headless: on\n${HEADLESS_ON_LINE}`);
});

test("AskUserQuestion goes on to the tool while headless is off", async ($, on) => {
  const w = setup(on);

  expect(answerOf(await $.tool.call({ tool: "AskUserQuestion", questions: [] }))).toEqual({ result: "beneath" });

  expect(w.passed).toEqual(["AskUserQuestion"]);
});

test("headless on writes true for the transcript and answers with the on line; status then reads on", async ($, on) => {
  const w = setup(on);

  expect(await headless($, "on")).toEqual({ result: `headless: on\n${HEADLESS_ON_LINE}` });

  expect(w.writes).toEqual([{ value: true, lasts: "transcript" }]);

  expect((await headless($, "status")).result?.startsWith("headless: on")).toBe(true);
});

test("headless off writes false and status reads off", async ($, on) => {
  const w = setup(on);

  expect(await headless($, "off")).toEqual({ result: "headless: off" });

  expect(w.writes).toEqual([{ value: false, lasts: "transcript" }]);

  expect(await headless($, "status")).toEqual({ result: "headless: off" });
});

for (const mode of ["ON", "toggle", 1]) {
  test(`headless with mode ${JSON.stringify(mode)} is refused and writes nothing`, async ($, on) => {
    const w = setup(on);

    expect(await headless($, mode)).toEqual({ deny: "headless: mode must be on, off or status" });

    expect(w.writes).toEqual([]);
  });
}

test("an unreadable headless flag counts as off: AskUserQuestion goes on and the turn end uses the off branch", async ($, on) => {
  const w = setup(on, { stateReadFails: true, jev: [verdict("done")] });

  expect(answerOf(await $.tool.call({ tool: "AskUserQuestion", questions: [] }))).toEqual({ result: "beneath" });

  await endTurn($, w, "All done.");

  expect(w.pushed).toEqual([`${NOTICE.turnDone}All done.`]);
});

test("a PushNotification that was not sent falls back to ui.notify", async ($, on) => {
  const w = setup(on, { jev: [verdict("done")], push: "unsent" });

  await endTurn($, w, "All done.");

  expect(w.pushed).toEqual([`${NOTICE.turnDone}All done.`]);
  expect(w.notified).toEqual([{ text: `${NOTICE.turnDone}All done.`, title: "decide" }]);
});

test("a subagent's turn end, an aborted turn and an error turn: nothing, nothing, a notice", async ($, on) => {
  const w = setup(on);

  await endTurn($, w, "Which one?", { agentId: "sub-1" });

  await $.turn.complete({ turnId: "t", reason: "aborted", answer: "", durationMs: 1, isAborted: true });

  await w.clock.settle();

  expect(w.pushed).toEqual([]);
  expect(w.jevInputs).toEqual([]);

  await $.turn.complete({ turnId: "t", reason: "error", answer: "", durationMs: 1, isAborted: false });

  await w.clock.settle();

  expect(w.pushed).toEqual(["Turn ended: error."]);
});

type Launch = { tool: string; text: string; id: string; agents?: Fixture["agents"] };

const LAUNCHES: Array<Launch> = [
  { tool: "Bash", text: "Command running in background with ID: bg1. Output is being written to: /tmp/bg1.output.", id: "bg1" },
  { tool: "Monitor", text: "Monitor started (task mon1, expires in 1m unless the source ends first).", id: "mon1" },
  { tool: "Workflow", text: "Workflow launched in background. Task ID: wf1\nSummary: sleep", id: "wf1" },
  { tool: "Agent", text: "Async agent launched successfully.\nagentId: ag1 (internal ID)", id: "ag1", agents: [{ id: "ag1", status: "running" }] },
];

const launched = ($: Engine, l: Launch) =>
  $.session.append({
    message: { type: "user", role: "user", content: [{ type: "tool_result", tool_use_id: "toolu_1", content: l.text }] },
    door: "tool-result",
    origin: { kind: "tool", tool: l.tool },
    uuid: `launch-${l.id}`,
  });

const finished = ($: Engine, id: string, status = "completed") =>
  $.session.append({
    message: { type: "user", role: "user", content: [{ type: "text", text: `<task-notification>\n<task-id>${id}</task-id>\n<status>${status}</status>\n</task-notification>` }] },
    door: "queue",
    origin: { kind: "engine" },
    uuid: `end-${id}`,
  });

for (const l of LAUNCHES) {
  for (const mode of ["on", "off"]) {
    test(`headless ${mode}, ${l.tool} work running: the turn end does nothing, the end of the work is judged normally`, async ($, on) => {
      const w = setup(on, { jev: [verdict("done")], agents: l.agents });

      if (mode === "on") {
        await headless($, "on");
      }

      await userTurn($);

      await launched($, l);

      await endTurn($, w, "Started it, waiting for it to finish.");

      await endTurn($, w, "Still waiting.");

      expect(w.jevInputs).toEqual([]);
      expect(w.pushed).toEqual([]);
      expect(w.submitted).toEqual([]);

      await finished($, l.id);

      await endTurn($, w, "It finished, all done.");

      expect(w.jevInputs.length).toBe(1);
      expect(w.pushed).toEqual([`${mode === "on" ? NOTICE.taskDone : NOTICE.turnDone}It finished, all done.`]);
      expect(w.submitted).toEqual([]);
    });
  }
}

test("a monitor that expired (its notice has no status) no longer holds the turn end", async ($, on) => {
  const w = setup(on, { jev: [verdict("done")] });

  await headless($, "on");

  await userTurn($);

  await launched($, LAUNCHES[1]);

  await $.session.append({
    message: { type: "user", role: "user", content: [{ type: "text", text: "<task-notification>\n<task-id>mon1</task-id>\n<event>[Monitor expired after 10s with 3 events delivered. Re-arm it if you still need the watch.]</event>\n</task-notification>" }] },
    door: "queue",
    origin: { kind: "engine" },
    uuid: "expired",
  });

  await endTurn($, w, "The monitor expired, all done.");

  expect(w.pushed).toEqual([`${NOTICE.taskDone}The monitor expired, all done.`]);
});

test("headless on, an early stop while two tasks run: silent until the last one ends, then the continue prompt", async ($, on) => {
  const w = setup(on, { jev: [verdict("stopped_early")] });

  await headless($, "on");

  await userTurn($);

  await launched($, LAUNCHES[0]);

  await launched($, LAUNCHES[2]);

  await finished($, "bg1");

  await endTurn($, w, EARLY);

  expect(w.submitted).toEqual([]);

  await finished($, "wf1", "failed");

  await endTurn($, w, EARLY);

  expect(w.submitted).toEqual([CONTINUE_PROMPT]);
});

test("a subagent's own background work, a typed lookalike notification and an agent that is gone do not hold the turn end", async ($, on) => {
  const w = setup(on, { jev: [verdict("done"), verdict("done"), verdict("done")] });
  const own = LAUNCHES[0];

  await $.session.append({ message: { type: "user", role: "user", content: [{ type: "tool_result", tool_use_id: "toolu_2", content: own.text }] }, door: "tool-result", origin: { kind: "tool", tool: "Bash" }, uuid: "sub-row", agentId: "sub-1" });

  await endTurn($, w, "First done.");

  expect(w.pushed).toEqual([`${NOTICE.turnDone}First done.`]);

  await launched($, own);

  await $.session.append({
    message: { type: "user", role: "user", content: [{ type: "text", text: "<task-notification>\n<task-id>bg1</task-id>\n<status>completed</status>\n</task-notification>" }] },
    door: "queue",
    origin: { kind: "composer" },
    uuid: "typed",
  });

  await endTurn($, w, "Second done.");

  expect(w.jevInputs.length).toBe(1);
  expect(w.pushed.length).toBe(1);

  await finished($, "bg1");

  await launched($, LAUNCHES[3]);

  await endTurn($, w, "Third done.");

  expect(w.pushed.at(-1)).toBe(`${NOTICE.turnDone}Third done.`);
});

const ON_WIDGET = { label: "Headless", checked: true, onChanged: { tool: "mcp__decide__headless" } };

const OFF_WIDGET = { label: "Headless", checked: false, onChanged: { tool: "mcp__decide__headless" } };

test("session.start registers the toolbar checkbox Headless, unchecked", async ($, on) => {
  const w = setup(on);

  await $.session.start(START);

  expect(w.widgets).toEqual([OFF_WIDGET]);
});

test("the headless tool re-sends the checkbox with the other state, and nothing when the mode did not change", async ($, on) => {
  const w = setup(on);

  await $.session.start(START);

  await headless($, "on");

  await headless($, "on");

  await headless($, "status");

  await headless($, "off");

  expect(w.widgets).toEqual([OFF_WIDGET, ON_WIDGET, OFF_WIDGET]);
});

test("the checkbox's checked flips headless and re-sends the widget with the new state", async ($, on) => {
  const w = setup(on);

  await $.session.start(START);

  expect(await $.tool.call({ tool: "mcp__decide__headless", checked: true })).toMatchObject({ result: expect.stringContaining("headless: on") });

  expect(await $.tool.call({ tool: "mcp__decide__headless", checked: false })).toMatchObject({ result: "headless: off" });

  expect(w.widgets).toEqual([OFF_WIDGET, ON_WIDGET, OFF_WIDGET]);
});

test("claude -p: no widget is registered", async ($, on) => {
  const w = setup(on);

  await $.session.start(PRINT_START);

  await headless($, "on");

  expect(w.widgets).toEqual([]);
});

test("a refused registration is retried at every turn start and logged once", async ($, on) => {
  const w = setup(on, { widgetDenials: 2 });

  await $.session.start(START);

  await userTurn($);

  await userTurn($);

  await userTurn($);

  expect(w.widgets).toEqual([OFF_WIDGET, OFF_WIDGET, OFF_WIDGET]);

  expect(w.logs.filter((l) => l.includes("registering the headless widget failed"))).toEqual(["registering the headless widget failed, retrying at every turn start: widget-space is not registered yet"]);
});

const PRESS = {
  name: "widget-space",
  tier: "user" as const,
  register(on: On) {
    on("turn.start", async ($, e, next) => {
      const r = await next(e);

      if (e.turnId === "press") {
        await $.tool.call({ tool: "mcp__decide__headless", mode: "on" });
      }

      return r;
    });
  },
};

test("a switch from the button does not silence the next turn end", { plugins: [PRESS] }, async ($, on) => {
  const w = setup(on, { jev: [verdict("done")] });

  await $.session.start(START);

  await $.prompt.submit({ wait: false, text: "/decide:headless off", command: { name: "decide:headless", args: "off" }, origin: { kind: "composer" } });

  await $.turn.start({ text: "Go on.", turnId: "press" });

  await endTurn($, w, "PR #2 is open.");

  expect(w.pushed).toEqual([`${NOTICE.taskDone}PR #2 is open.`]);
});
