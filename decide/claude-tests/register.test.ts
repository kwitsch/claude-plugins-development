// Mod tests: run under vitest on src/hooks/register.ts and under `claude plugin test` (pnpm --filter decide
// test:plugin) on the built plugin/hooks/register.js, with the same test names. Imports only the engine's kit,
// ./copies.ts and the incident fixture ./incident.ts. Not driven here: the side pane drawing (`ui.render` for `{ component: "Pane", requestId: PANE_ID }`)
// needs a mounted Pane whose props the kit cannot build portably; the spec's live check 10 covers it.
import { expect, mock, test } from "claude-code/testing";
import type { On, TestApi } from "claude-code/testing";
import { ASK_DENY, ESCALATE_ASK, ESCALATE_HEADLESS, HEADLESS_ON_LINE, HEADLESS_STUCK_NOTICE, MAX_FOLLOW_UPS, MODE_TOOL, OPEN_QUESTION_NOTICE, PANE_ID, PANE_MAX_BYTES, QUESTION_SKILL, SKILLS_SERVER, TASK_COMPLETE, TASK_DONE_NOTICE, TURN_DONE_NOTICE, VARIANT_SKILL, VERIFY_HEADLESS } from "./copies.ts";
import { INCIDENT } from "./incident.ts";

const HEADLESS_TOOL = "mcp__decide__headless";
const PANE_TOOL = "mcp__decide__pane";
const START = { cwd: "/proj", surface: "terminal", isInteractive: true };
const PRINT_START = { cwd: "/proj", surface: null, isInteractive: false };
const DOC = "/proj/docs/plan.md";
const DOC_TEXT = "# Plan\n\nStep one.";
const Q = "Use A or B?";

type Notice = { text: string; title: unknown };

/**
 * How the `PushNotification` stub answers: `sent` (pushSent, the default), `unsent` (disabledReason `user_present`),
 * `deny` (no such tool). The mod falls back to `ui.notify` for the last two.
 */
type Push = "sent" | "unsent" | "deny";

/**
 * What the `ui.notify` stub records when its input arrives empty: the vitest kit (0.27.1) maps no positional
 * arguments for `ui.notify`, so `$.ui.notify(text, { title })` reaches the stub as `{}` there. The engine under
 * `claude plugin test` delivers both, and there the full notice is asserted.
 */
const UNREAD: Notice = { text: "(not delivered by the kit)", title: undefined };

/** The expected notices, each one the stub could not read replaced by UNREAD (the count is checked either way). */
const notices = (w: World, want: Array<Notice>) => want.map((n, i) => (w.notified[i] === UNREAD ? UNREAD : n));

type FileFixture = { text: string; size?: number; isLink?: boolean };

/** How decide's MCP server answers the mode report: `ok` (the default), `deny` (the call is refused), `offline` (not connected), `hang` (the call never answers). */
type Mcp = "ok" | "deny" | "offline" | "hang";

/** The name `$.mcp.connect` answers for decide's server, as Claude Code lists it. */
const SERVER_NAME = `plugin:decide:${SKILLS_SERVER}`;

type Fixture = { files?: Record<string, FileFixture>; placed?: boolean; openFails?: boolean; closeFails?: boolean; push?: Push; stateReadFails?: boolean; mcp?: Mcp };

/**
 * Stubs every `$` op the mod uses beneath it and records what the mod did. `$.state` is the kit's own store; the
 * `state.set` stub only records the write and passes it on. One call per test, before the first `$` call.
 */
function setup(on: On, fx: Fixture = {}) {
  const specs: Array<{ name: unknown; isDeferred: unknown }> = [];
  const submitted: Array<string> = [];
  const notified: Array<Notice> = [];
  const pushed: Array<unknown> = [];
  const opened: Array<{ id: string; title: unknown }> = [];
  const closed: Array<string> = [];
  const writes: Array<{ value: unknown; lasts: unknown }> = [];
  const passed: Array<string> = [];
  const reads: Array<number | undefined> = [];
  const skills: Array<string> = [];
  const connects: Array<string> = [];
  const modes: Array<{ server: string; tool: string; mode: unknown }> = [];
  const calls: Array<string> = [];
  const files = fx.files ?? {};
  const clock = mock.clock(on);

  on("mcp.connect", (_$, e) => {
    connects.push(String(e.server));

    return { value: fx.mcp === "offline" ? { isConnected: false, reason: "failed", message: "the server is not connected" } : { isConnected: true, server: SERVER_NAME } };
  });

  on("mcp.call", (_$, e) => {
    calls.push(String(e.tool));

    if (fx.mcp === "hang") {
      return new Promise<never>(() => undefined);
    }

    if (fx.mcp === "deny") {
      return { deny: "the server went away" };
    }

    modes.push({ server: String(e.server), tool: String(e.tool), mode: e.args["mode"] });

    return { value: { content: [{ type: "text", text: `mode: ${String(e.args["mode"])}` }], isError: false } };
  });

  on("tool.register", async (_$, e) => {
    specs.push({ name: e.name, isDeferred: e.isDeferred });

    return { value: { tool: `mcp__decide__${String(e.name)}` } };
  });

  on("tool.call", (_$, e) => {
    if (e.tool === "PushNotification") {
      pushed.push(e.message);

      if (fx.push === "deny") {
        return { deny: "No such tool available: PushNotification" };
      }

      return { result: fx.push === "unsent" ? { message: String(e.message), disabledReason: "user_present" } : { message: String(e.message), pushSent: true } };
    }

    passed.push(String(e.tool));

    if (e.tool === "Skill") {
      skills.push(String(e.skill));
    }

    return { result: "beneath" };
  });

  on("state.get", (_$, e, next) => (fx.stateReadFails === true ? { deny: "state store unavailable" } : next(e)));

  on("ui.log", () => ({ value: undefined }));

  on("session.start", async (_$, e) => ({ cwd: e.cwd }));

  on("session.end", (_$, e) => ({ sessionId: String(e.sessionId) }));

  on("turn.start", (_$, e) => ({ turnId: e.turnId }));

  on("turn.complete", () => ({ text: "" }));

  on("prompt.submit", (_$, e) => {
    submitted.push(String(e.text));

    return { text: String(e.text) };
  });

  on("ui.notify", (_$, e) => {
    notified.push("text" in e ? { text: String(e.text), title: e.title } : UNREAD);

    return { value: { isSent: true, channel: "kitty" } };
  });

  on("ui.open", (_$, e) => {
    if (fx.openFails === true) {
      return { deny: "open failed" };
    }

    opened.push({ id: String(e.id), title: e.title });

    return { value: fx.placed === false ? { isPlaced: false, reason: "narrow terminal" } : { isPlaced: true } };
  });

  on("ui.close", (_$, e) => {
    if (fx.closeFails === true) {
      return { deny: "close failed" };
    }

    closed.push(String(e.id));

    return { value: undefined };
  });

  on("state.set", (_$, e, next) => {
    writes.push({ value: e.value, lasts: e.lasts });

    return next(e);
  });

  on("fs.stat", (_$, e) => {
    const f = files[String(e.path)];

    return f === undefined ? { deny: "ENOENT" } : { value: { kind: "file", size: f.size ?? new TextEncoder().encode(f.text).length, mtimeMs: 0, isLink: f.isLink === true } };
  });

  // Fixture texts are ASCII, so a byte length is the same string length.
  on("fs.read", (_$, e) => {
    const f = files[String(e.path)];
    const length = typeof e.length === "number" ? e.length : undefined;

    reads.push(length);

    return f === undefined ? { deny: "ENOENT" } : { value: f.text.slice(0, length) };
  });

  return { specs, submitted, notified, pushed, opened, closed, writes, passed, reads, skills, connects, modes, calls, clock };
}

type World = ReturnType<typeof setup>;

const answerOf = (value: unknown) => {
  const answer: { result?: string; deny?: string } = typeof value === "object" && value !== null ? value : {};

  return answer;
};

const question = (i: number) => `Question ${i}: A or B?`;

async function endTurn($: TestApi, w: World, answer: string, extra: Record<string, unknown> = {}) {
  await $.turn.complete({ turnId: "t", reason: "answer", answer, durationMs: 1, isAborted: false, ...extra });

  await w.clock.settle();
}

const ownTurn = ($: TestApi) => $.turn.start({ text: "", turnId: "own" });

const userTurn = ($: TestApi) => $.turn.start({ text: "Go on.", turnId: "user" });

const headless = async ($: TestApi, mode: unknown) => answerOf(await $.tool.call({ tool: HEADLESS_TOOL, mode }));

const pane = async ($: TestApi, input: Record<string, unknown>) => answerOf(await $.tool.call({ tool: PANE_TOOL, ...input }));

test("session.start registers the headless and pane tools, both deferred", async ($, on) => {
  const w = setup(on);

  await $.session.start(START);

  expect(w.specs).toEqual([{ name: "headless", isDeferred: true }, { name: "pane", isDeferred: true }]);
});

test("a main-loop answer without a question notifies that the turn ended and submits nothing", async ($, on) => {
  const w = setup(on);

  await endTurn($, w, "All done.");

  expect(w.pushed).toEqual([`${TURN_DONE_NOTICE}All done.`]);
  expect(w.notified).toEqual([]);
  expect(w.submitted).toEqual([]);
});

const ESCALATE_ROWS = [
  { name: "headless off, an answer ending in a question", on: false, answer: `I can do it two ways.\n\n${Q}`, want: ESCALATE_ASK },
  { name: "headless on, an answer ending in a question", on: true, answer: `I can do it two ways.\n\n${Q}`, want: ESCALATE_HEADLESS },
  { name: "headless off, a question in the first paragraph and a statement last", on: false, answer: `${Q}\n\nI will wait for the decision.`, want: ESCALATE_ASK },
  { name: "headless on, a question in the first paragraph and a statement last", on: true, answer: `${Q}\n\nI will wait for the decision.`, want: ESCALATE_HEADLESS },
];

for (const row of ESCALATE_ROWS) {
  test(`${row.name}: one follow-up prompt, no notification`, async ($, on) => {
    const w = setup(on);

    if (row.on) {
      await headless($, "on");
    }

    await endTurn($, w, row.answer);

    expect(w.submitted).toEqual([row.want]);
    expect(w.notified).toEqual([]);
    expect(w.pushed).toEqual([]);
  });
}

test("a ? only inside a fenced block and a URL notifies and submits nothing", async ($, on) => {
  const w = setup(on);

  await endTurn($, w, "Run this:\n\n```\nls?\n```\n\nSee https://x.dev/a?b=1 for more.");

  expect(w.pushed).toEqual([`${TURN_DONE_NOTICE}See for more.`]);
  expect(w.notified).toEqual([]);
  expect(w.submitted).toEqual([]);
});

const DONE = `PR #1 is open.\n\n${TASK_COMPLETE}`;

test("headless on, an answer without a question and without the marker submits the verification follow-up, no finish notification", async ($, on) => {
  const w = setup(on);

  await headless($, "on");
  await userTurn($);
  await endTurn($, w, "All done.");

  expect(w.submitted).toEqual([VERIFY_HEADLESS]);
  expect(w.pushed).toEqual([]);
  expect(w.notified).toEqual([]);
});

test("headless on, an answer with the marker notifies that the headless task finished", async ($, on) => {
  const w = setup(on);

  await headless($, "on");
  await userTurn($);
  await endTurn($, w, DONE);

  expect(w.pushed).toEqual([`${TASK_DONE_NOTICE}PR #1 is open.`]);
  expect(w.notified).toEqual([]);
  expect(w.submitted).toEqual([]);
});

test("headless on, the marker wins over a stray question mark", async ($, on) => {
  const w = setup(on);

  await headless($, "on");
  await userTurn($);
  await endTurn($, w, `Why did Task 8 fail? A typo, fixed.\n\n${DONE}`);

  expect(w.pushed).toEqual([`${TASK_DONE_NOTICE}PR #1 is open.`]);
  expect(w.submitted).toEqual([]);
});

const INCIDENT_ROWS = [
  { name: "headless off", start: START, on: false, want: ESCALATE_ASK },
  { name: "headless on", start: START, on: true, want: ESCALATE_HEADLESS },
  { name: "claude -p", start: PRINT_START, on: false, want: ESCALATE_HEADLESS },
];

for (const row of INCIDENT_ROWS) {
  test(`${row.name}: the incident's final message (an Open decision, no question mark) escalates and raises no notification`, async ($, on) => {
    const w = setup(on);

    await $.session.start(row.start);

    if (row.on) {
      await headless($, "on");
    }

    await userTurn($);
    await endTurn($, w, INCIDENT);

    expect(w.submitted).toEqual([row.want]);
    expect(w.pushed).toEqual([]);
    expect(w.notified).toEqual([]);
  });
}

test("headless on, the incident run to the end: escalation, verification after an unmarked report, one finish notification at the marker", async ($, on) => {
  const w = setup(on);

  await headless($, "on");
  await userTurn($);
  await endTurn($, w, INCIDENT);
  await ownTurn($);
  await endTurn($, w, "Decided skills: plugin (decider: the client does not load MCP skills).\n\nTask 8 passes with plugin skills.");
  await ownTurn($);
  await endTurn($, w, DONE);

  expect(w.submitted).toEqual([ESCALATE_HEADLESS, VERIFY_HEADLESS]);
  expect(w.pushed).toEqual([`${TASK_DONE_NOTICE}PR #1 is open.`]);
});

test("headless on, the same unmarked answer after the verification follow-up stops with the stuck notice", async ($, on) => {
  const w = setup(on);

  await headless($, "on");
  await userTurn($);
  await endTurn($, w, "Task 8 failed, so I stopped here.");
  await ownTurn($);
  await endTurn($, w, "Task 8 failed, so I stopped here.");

  expect(w.submitted).toEqual([VERIFY_HEADLESS]);
  expect(w.pushed).toEqual([`${HEADLESS_STUCK_NOTICE}Task 8 failed, so I stopped here.`]);
});

test("headless on, unmarked answers alternating between two texts stop at the first one that comes back", async ($, on) => {
  const w = setup(on);

  await headless($, "on");
  await userTurn($);
  await endTurn($, w, "Still blocked by a permission.");
  await ownTurn($);
  await endTurn($, w, "Still blocked, nothing changed.");
  await ownTurn($);
  await endTurn($, w, "Still blocked by a permission.");

  expect(w.submitted).toEqual([VERIFY_HEADLESS, VERIFY_HEADLESS]);
  expect(w.pushed).toEqual([`${HEADLESS_STUCK_NOTICE}Still blocked by a permission.`]);
});

const MODE_ROWS = [
  { mode: "off", on: false, escalate: ESCALATE_ASK, notice: OPEN_QUESTION_NOTICE },
  { mode: "on", on: true, escalate: ESCALATE_HEADLESS, notice: HEADLESS_STUCK_NOTICE },
];

for (const row of MODE_ROWS) {
  test(`headless ${row.mode}: an identical repeated question stops the escalation and a user turn resets it`, async ($, on) => {
    const w = setup(on);

    if (row.on) {
      await headless($, "on");
    }

    await userTurn($);
    await endTurn($, w, "Use A or B?");
    await ownTurn($);
    await endTurn($, w, "Use C or D?");

    expect(w.submitted).toEqual([row.escalate, row.escalate]);

    await ownTurn($);
    await endTurn($, w, "Use C or D?");

    expect(w.submitted).toEqual([row.escalate, row.escalate]);
    expect(w.pushed).toEqual([`${row.notice}Use C or D?`]);
    expect(w.notified).toEqual([]);

    await userTurn($);
    await endTurn($, w, "Use C or D?");

    expect(w.submitted).toEqual([row.escalate, row.escalate, row.escalate]);
  });
}

test("headless on keeps deciding: six own follow-ups with new questions are all escalated", async ($, on) => {
  const w = setup(on);

  await headless($, "on");
  await userTurn($);

  for (let i = 1; i <= 6; i++) {
    if (i > 1) {
      await ownTurn($);
    }

    await endTurn($, w, question(i));
  }

  expect(w.submitted).toEqual([ESCALATE_HEADLESS, ESCALATE_HEADLESS, ESCALATE_HEADLESS, ESCALATE_HEADLESS, ESCALATE_HEADLESS, ESCALATE_HEADLESS]);
  expect(w.notified).toEqual([]);
  expect(w.pushed).toEqual([]);
});

for (const row of MODE_ROWS) {
  test(`headless ${row.mode}: the runaway guard stops after MAX_FOLLOW_UPS own follow-ups, keeps the flag, and a user turn resets it`, { timeoutMs: 60_000 }, async ($, on) => {
    const w = setup(on);

    if (row.on) {
      await headless($, "on");
    }

    await userTurn($);

    for (let i = 1; i <= MAX_FOLLOW_UPS; i++) {
      if (i > 1) {
        await ownTurn($);
      }

      await endTurn($, w, question(i));
    }

    expect(w.submitted.length).toBe(MAX_FOLLOW_UPS);
    expect(w.notified).toEqual([]);
    expect(w.pushed).toEqual([]);

    const writesBefore = w.writes.length;
    const submittedBefore = w.submitted.length;

    await ownTurn($);
    await endTurn($, w, question(MAX_FOLLOW_UPS + 1));

    expect(w.submitted.slice(submittedBefore)).toEqual([]);
    expect(w.pushed).toEqual([`${row.notice}${question(MAX_FOLLOW_UPS + 1)}`]);
    expect(w.notified).toEqual([]);
    expect(w.writes.slice(writesBefore)).toEqual([]);

    await userTurn($);
    await endTurn($, w, question(MAX_FOLLOW_UPS + 2));

    expect(w.submitted.slice(submittedBefore)).toEqual([row.escalate]);
  });
}

test("session.start resets the repeat guard: the same question escalates again", async ($, on) => {
  const w = setup(on);

  await $.session.start(START);
  await endTurn($, w, Q);
  await ownTurn($);
  await $.session.start(START);
  await endTurn($, w, Q);

  expect(w.submitted).toEqual([ESCALATE_ASK, ESCALATE_ASK]);
  expect(w.notified).toEqual([]);
  expect(w.pushed).toEqual([]);
});

test("session.end resets the repeat guard and closes an open pane", async ($, on) => {
  const w = setup(on, { files: { [DOC]: { text: DOC_TEXT } } });

  await endTurn($, w, Q);
  await ownTurn($);

  expect((await pane($, { action: "open", path: DOC })).result).toBe("pane: opened");

  await $.session.end({ reason: "clear", sessionId: "s1" });

  expect(w.closed).toEqual([PANE_ID]);

  await endTurn($, w, Q);

  expect(w.submitted).toEqual([ESCALATE_ASK, ESCALATE_ASK]);
});

test("a subagent's turn end and an aborted turn change nothing", async ($, on) => {
  const w = setup(on);

  await endTurn($, w, Q, { agentId: "a1" });
  await endTurn($, w, Q, { reason: "aborted", isAborted: true });

  expect(w.submitted).toEqual([]);
  expect(w.notified).toEqual([]);
  expect(w.pushed).toEqual([]);
});

const SPAWN_ROWS = [
  { name: "a background decide:decider spawn runs in the foreground", subagentType: "decide:decider", background: true, want: false },
  { name: "a foreground decide:decider spawn stays in the foreground", subagentType: "decide:decider", background: false, want: false },
  { name: "another agent's background spawn stays in the background", subagentType: "taskflow:decider", background: true, want: true },
];

for (const row of SPAWN_ROWS) {
  test(row.name, async ($, on) => {
    setup(on);

    const seen: Array<unknown> = [];

    on("agent.spawn", (_$, e) => {
      seen.push(e.background);

      return { model: "opus", agentId: "a1" };
    });

    await $.agent.spawn({
      tool_use_id: "toolu_1",
      prompt: "{}",
      description: "Headless decision",
      subagentType: row.subagentType,
      provider: { plugin: "decide", tier: "user" },
      parentModel: "opus",
      background: row.background,
      fork: false,
    });

    expect(seen).toEqual([row.want]);
  });
}

test("headless on writes true for the transcript and answers with the on line", async ($, on) => {
  const w = setup(on);

  expect((await headless($, "on")).result).toBe(`headless: on\n${HEADLESS_ON_LINE}`);
  expect(w.writes).toEqual([{ value: true, lasts: "transcript" }]);
  expect((await headless($, "status")).result).toBe(`headless: on\n${HEADLESS_ON_LINE}`);
});

test("headless off writes false for the transcript and status then reads off", async ($, on) => {
  const w = setup(on);

  await headless($, "on");

  expect((await headless($, "off")).result).toBe("headless: off");
  expect(w.writes).toEqual([{ value: true, lasts: "transcript" }, { value: false, lasts: "transcript" }]);
  expect((await headless($, "status")).result).toBe("headless: off");
});

test("headless status in a fresh session reads off and writes nothing", async ($, on) => {
  const w = setup(on);

  expect((await headless($, "status")).result).toBe("headless: off");
  expect(w.writes).toEqual([]);
});

for (const mode of ["ON", "toggle", 1]) {
  test(`headless with mode ${JSON.stringify(mode)} is refused and writes nothing`, async ($, on) => {
    const w = setup(on);

    expect((await headless($, mode)).deny).toBe("headless: mode must be on, off or status");
    expect(w.writes).toEqual([]);
  });
}

test("AskUserQuestion is refused with ASK_DENY while headless is on", async ($, on) => {
  const w = setup(on);

  await headless($, "on");

  expect(answerOf(await $.tool.call({ tool: "AskUserQuestion", questions: [] })).deny).toBe(ASK_DENY);
  expect(w.passed).toEqual([]);
});

test("AskUserQuestion goes on to the tool while headless is off", async ($, on) => {
  const w = setup(on);

  expect(answerOf(await $.tool.call({ tool: "AskUserQuestion", questions: [] })).result).toBe("beneath");
  expect(w.passed).toEqual(["AskUserQuestion"]);
});

test("pane open of a markdown file opens decide-file titled with its base name, and close closes it", async ($, on) => {
  const w = setup(on, { files: { [DOC]: { text: DOC_TEXT } } });

  expect((await pane($, { action: "open", path: DOC })).result).toBe("pane: opened");
  expect(w.opened).toEqual([{ id: PANE_ID, title: "plan.md" }]);
  expect((await pane($, { action: "close" })).result).toBe("pane: closed");
  expect(w.closed).toEqual([PANE_ID]);
});

test("pane open while headless is on is refused and opens nothing", async ($, on) => {
  const w = setup(on, { files: { [DOC]: { text: DOC_TEXT } } });

  await headless($, "on");

  expect((await pane($, { action: "open", path: DOC })).deny).toBe("pane: headless mode is on, no side pane");
  expect(w.opened).toEqual([]);
});

const PANE_DENY_ROWS = [
  { name: "a symbolic link", file: { text: DOC_TEXT, isLink: true }, deny: `pane: ${JSON.stringify(DOC)} is a symbolic link` },
  { name: "a file one byte over PANE_MAX_BYTES", file: { text: DOC_TEXT, size: PANE_MAX_BYTES + 1 }, deny: `pane: ${JSON.stringify(DOC)} is over the ${PANE_MAX_BYTES}-byte cap` },
];

for (const row of PANE_DENY_ROWS) {
  test(`pane open of ${row.name} is refused and opens nothing`, async ($, on) => {
    const w = setup(on, { files: { [DOC]: row.file } });

    expect((await pane($, { action: "open", path: DOC })).deny).toBe(row.deny);
    expect(w.opened).toEqual([]);
  });
}

test("pane open of a file of exactly PANE_MAX_BYTES bytes opens", async ($, on) => {
  const w = setup(on, { files: { [DOC]: { text: DOC_TEXT, size: PANE_MAX_BYTES } } });

  expect((await pane($, { action: "open", path: DOC })).result).toBe("pane: opened");
  expect(w.opened).toEqual([{ id: PANE_ID, title: "plan.md" }]);
});

test("pane open of a file that grew past PANE_MAX_BYTES after the stat is refused, the read bounded", async ($, on) => {
  const w = setup(on, { files: { [DOC]: { text: "x".repeat(PANE_MAX_BYTES + 2), size: 10 } } });

  expect((await pane($, { action: "open", path: DOC })).deny).toBe(`pane: ${JSON.stringify(DOC)} is over the ${PANE_MAX_BYTES}-byte cap`);
  expect(w.opened).toEqual([]);
  // The vitest kit (0.27.1) maps only `path` for `fs.read`, so there the length arrives undefined; the engine under
  // `claude plugin test` delivers it, and there the bound is asserted.
  expect(w.reads).toEqual(w.reads[0] === undefined ? [undefined] : [PANE_MAX_BYTES + 1]);
});

test("pane open of a missing file is refused", async ($, on) => {
  const w = setup(on);

  expect((await pane($, { action: "open", path: DOC })).deny).toMatch(/^pane: /);
  expect(w.opened).toEqual([]);
});

test("an unplaced pane answers not shown with the reason", async ($, on) => {
  setup(on, { files: { [DOC]: { text: DOC_TEXT } }, placed: false });

  expect((await pane($, { action: "open", path: DOC })).result).toBe("pane: not shown (narrow terminal)");
});

const PANE_INPUT_ROWS = [
  { input: { action: "show" }, deny: "pane: action must be open or close" },
  { input: { action: "open", path: "docs/plan.md" }, deny: "pane: path must be an absolute path to a .md file" },
];

for (const row of PANE_INPUT_ROWS) {
  test(`pane input ${JSON.stringify(row.input)} is refused`, async ($, on) => {
    setup(on);

    expect((await pane($, row.input)).deny).toBe(row.deny);
  });
}

test("a main-loop turn end closes a pane that is still open and still notifies", async ($, on) => {
  const w = setup(on, { files: { [DOC]: { text: DOC_TEXT } } });

  await pane($, { action: "open", path: DOC });
  await endTurn($, w, "All done.");

  expect(w.closed).toEqual([PANE_ID]);
  expect(w.pushed).toEqual([`${TURN_DONE_NOTICE}All done.`]);
  expect(w.notified).toEqual([]);
});

test("a rejected pane close at turn end still notifies", async ($, on) => {
  const w = setup(on, { files: { [DOC]: { text: DOC_TEXT } }, closeFails: true });

  await pane($, { action: "open", path: DOC });
  await endTurn($, w, "All done.");

  expect(w.pushed).toEqual([`${TURN_DONE_NOTICE}All done.`]);
  expect(w.notified).toEqual([]);
});

test("a rejected pane close at turn end still escalates an open question", async ($, on) => {
  const w = setup(on, { files: { [DOC]: { text: DOC_TEXT } }, closeFails: true });

  await pane($, { action: "open", path: DOC });
  await endTurn($, w, question(1));

  expect(w.submitted).toEqual([ESCALATE_ASK]);
});

test("a rejected pane open leaves no close queued for the turn end", async ($, on) => {
  const w = setup(on, { files: { [DOC]: { text: DOC_TEXT } }, openFails: true });

  expect((await pane($, { action: "open", path: DOC })).deny).toMatch(/^pane: /);
  await endTurn($, w, "All done.");

  expect(w.closed).toEqual([]);
});

const FALLBACK_ROWS: Array<{ name: string; push: Push }> = [
  { name: "PushNotification reports the notice unsent", push: "unsent" },
  { name: "PushNotification is refused", push: "deny" },
];

for (const row of FALLBACK_ROWS) {
  test(`${row.name}: the notice goes through ui.notify instead`, async ($, on) => {
    const w = setup(on, { push: row.push });

    await endTurn($, w, "All done.");

    expect(w.pushed).toEqual([`${TURN_DONE_NOTICE}All done.`]);
    expect(w.notified).toEqual(notices(w, [{ text: `${TURN_DONE_NOTICE}All done.`, title: "decide" }]));
  });
}

test("the turn that switches headless on raises no finish notification, the next turn's end does", async ($, on) => {
  const w = setup(on);

  await userTurn($);
  await headless($, "on");
  await endTurn($, w, "Headless mode is on.");

  expect(w.pushed).toEqual([]);
  expect(w.notified).toEqual([]);

  await userTurn($);
  await endTurn($, w, DONE);

  expect(w.pushed).toEqual([`${TASK_DONE_NOTICE}PR #1 is open.`]);
});

test("a turn that switches headless on and then off notifies that the turn ended", async ($, on) => {
  const w = setup(on);

  await userTurn($);
  await headless($, "on");
  await headless($, "off");
  await endTurn($, w, "All done.");

  expect(w.pushed).toEqual([`${TURN_DONE_NOTICE}All done.`]);
});

test("claude -p without a stored flag: a question escalates with ESCALATE_HEADLESS", async ($, on) => {
  const w = setup(on);

  await $.session.start(PRINT_START);
  await endTurn($, w, `I can do it two ways.\n\n${Q}`);

  expect(w.submitted).toEqual([ESCALATE_HEADLESS]);
  expect(w.pushed).toEqual([]);
});

test("claude -p without a stored flag: an unmarked turn end gets the verification follow-up, the marked one notifies that the headless task finished", async ($, on) => {
  const w = setup(on);

  await $.session.start(PRINT_START);
  await endTurn($, w, "All done.");

  expect(w.submitted).toEqual([VERIFY_HEADLESS]);
  expect(w.pushed).toEqual([]);

  await ownTurn($);
  await endTurn($, w, DONE);

  expect(w.pushed).toEqual([`${TASK_DONE_NOTICE}PR #1 is open.`]);
  expect(w.submitted).toEqual([VERIFY_HEADLESS]);
});

test("claude -p without a stored flag: status reads on, AskUserQuestion and pane open are refused", async ($, on) => {
  const w = setup(on, { files: { [DOC]: { text: DOC_TEXT } } });

  await $.session.start(PRINT_START);

  expect((await headless($, "status")).result).toBe(`headless: on\n${HEADLESS_ON_LINE}`);
  expect(answerOf(await $.tool.call({ tool: "AskUserQuestion", questions: [] })).deny).toBe(ASK_DENY);
  expect((await pane($, { action: "open", path: DOC })).deny).toBe("pane: headless mode is on, no side pane");
  expect(w.passed).toEqual([]);
  expect(w.opened).toEqual([]);
  expect(w.writes).toEqual([]);
});

test("claude -p: headless off stores false and still answers on", async ($, on) => {
  const w = setup(on);

  await $.session.start(PRINT_START);

  expect((await headless($, "off")).result).toBe(`headless: on\n${HEADLESS_ON_LINE}`);
  expect(w.writes).toEqual([{ value: false, lasts: "transcript" }]);
});

test("claude -p: the turn that runs headless on raises no finish notification", async ($, on) => {
  const w = setup(on);

  await $.session.start(PRINT_START);
  await headless($, "on");
  await endTurn($, w, "Headless mode is on.");

  expect(w.pushed).toEqual([]);
  expect(w.notified).toEqual([]);
});

test("an unreadable headless flag counts as off: AskUserQuestion goes on to the tool and status reads off", async ($, on) => {
  const fx: Fixture = {};
  const w = setup(on, fx);

  await headless($, "on");

  fx.stateReadFails = true;

  expect(answerOf(await $.tool.call({ tool: "AskUserQuestion", questions: [] })).result).toBe("beneath");
  expect(w.passed).toEqual(["AskUserQuestion"]);
  expect((await headless($, "status")).result).toBe("headless: off");
});

test("an unreadable headless flag counts as off at the turn end", async ($, on) => {
  const fx: Fixture = {};
  const w = setup(on, fx);

  await headless($, "on");

  fx.stateReadFails = true;

  await userTurn($);
  await endTurn($, w, Q);

  expect(w.submitted).toEqual([ESCALATE_ASK]);

  await userTurn($);
  await endTurn($, w, "All done.");

  expect(w.pushed).toEqual([`${TURN_DONE_NOTICE}All done.`]);
});

test("an unreadable headless flag in claude -p: AskUserQuestion is refused", async ($, on) => {
  const fx: Fixture = {};
  const w = setup(on, fx);

  await $.session.start(PRINT_START);
  await headless($, "off");

  fx.stateReadFails = true;

  expect(answerOf(await $.tool.call({ tool: "AskUserQuestion", questions: [] })).deny).toBe(ASK_DENY);
  expect(w.passed).toEqual([]);
});

const report = (mode: string) => ({ server: SERVER_NAME, tool: MODE_TOOL, mode });

/** Every name the question skill can be called by: the stub and both variants, bare and with the plugin prefix. */
const QUESTION_NAMES = [QUESTION_SKILL, VARIANT_SKILL.interactive, VARIANT_SKILL.headless].flatMap((n) => [n, `decide:${n}`]);

const SKILL_ROWS = [
  { name: "headless off", start: START, on: false, readFails: false, want: `decide:${VARIANT_SKILL.interactive}` },
  { name: "headless on", start: START, on: true, readFails: false, want: `decide:${VARIANT_SKILL.headless}` },
  { name: "claude -p without a stored flag", start: PRINT_START, on: false, readFails: false, want: `decide:${VARIANT_SKILL.headless}` },
  { name: "an unreadable headless flag", start: START, on: true, readFails: true, want: `decide:${VARIANT_SKILL.interactive}` },
];

for (const row of SKILL_ROWS) {
  test(`${row.name}: every name of the question skill runs ${row.want}`, async ($, on) => {
    const fx: Fixture = {};
    const w = setup(on, fx);

    await $.session.start(row.start);

    if (row.on) {
      await headless($, "on");
    }

    fx.stateReadFails = row.readFails;

    for (const skill of QUESTION_NAMES) {
      expect(answerOf(await $.tool.call({ tool: "Skill", skill })).result).toBe("beneath");
    }

    expect(w.skills).toEqual(QUESTION_NAMES.map(() => row.want));
  });
}

test("a switch in the same turn changes the variant of the next Skill call", async ($, on) => {
  const w = setup(on);

  await $.session.start(START);
  await $.tool.call({ tool: "Skill", skill: "decide:resolve-questions" });
  await headless($, "on");
  await $.tool.call({ tool: "Skill", skill: "decide:resolve-questions" });
  await headless($, "off");
  await $.tool.call({ tool: "Skill", skill: "decide:resolve-questions" });

  expect(w.skills).toEqual([`decide:${VARIANT_SKILL.interactive}`, `decide:${VARIANT_SKILL.headless}`, `decide:${VARIANT_SKILL.interactive}`]);
});

test("other skills, the MCP-served question skill among them, are left alone", async ($, on) => {
  const w = setup(on);

  await $.session.start(START);
  await headless($, "on");

  const others = [`${SKILLS_SERVER}:${QUESTION_SKILL}`, "decide:headless", "taskflow:decide", "simplify"];

  for (const skill of others) {
    await $.tool.call({ tool: "Skill", skill });
  }

  expect(w.skills).toEqual(others);
});

test("session.start reports interactive to decide's MCP server, claude -p reports headless", async ($, on) => {
  const w = setup(on);

  await $.session.start(START);

  expect(w.connects).toEqual([SKILLS_SERVER]);
  expect(w.modes).toEqual([report("interactive")]);

  await $.session.start(PRINT_START);

  expect(w.modes).toEqual([report("interactive"), report("headless")]);
  expect(w.connects).toEqual([SKILLS_SERVER]);
});

test("headless on and off report the new mode at once, status reports nothing", async ($, on) => {
  const w = setup(on);

  await $.session.start(START);
  await headless($, "on");
  await headless($, "status");
  await headless($, "off");

  expect(w.modes).toEqual([report("interactive"), report("headless"), report("interactive")]);
});

test("claude -p: headless off still reports headless", async ($, on) => {
  const w = setup(on);

  await $.session.start(PRINT_START);
  await headless($, "off");

  expect(w.modes).toEqual([report("headless"), report("headless")]);
});

test("every main turn.start reports the effective mode again, a subagent's turn.start reports nothing", async ($, on) => {
  const fx: Fixture = {};
  const w = setup(on, fx);

  await $.session.start(START);
  await headless($, "on");
  await userTurn($);
  await $.turn.start({ text: "", turnId: "sub", agentId: "a1" });

  fx.stateReadFails = true;

  await userTurn($);

  expect(w.modes).toEqual([report("interactive"), report("headless"), report("headless"), report("interactive")]);
});

for (const mcp of ["deny", "offline"] as const) {
  test(`a mode report that fails (${mcp}) changes nothing else and connects again at the next report`, async ($, on) => {
    const w = setup(on, { mcp });

    await $.session.start(START);

    expect((await headless($, "on")).result).toBe(`headless: on\n${HEADLESS_ON_LINE}`);

    await userTurn($);
    await $.tool.call({ tool: "Skill", skill: "decide:resolve-questions" });

    expect(w.connects).toEqual([SKILLS_SERVER, SKILLS_SERVER, SKILLS_SERVER]);
    expect(w.modes).toEqual([]);
    expect(w.skills).toEqual([`decide:${VARIANT_SKILL.headless}`]);
  });
}

test("a mode report that hangs is cut off, and the session asks the server no more until the next session start", async ($, on) => {
  const fx: Fixture = {};
  const w = setup(on, fx);

  await $.session.start(START);

  fx.mcp = "hang";

  let settled = false;
  const turn = userTurn($).then(() => {
    settled = true;
  });

  await w.clock.advance(60_000);
  await turn;

  expect(settled).toBe(true);

  await userTurn($);
  await headless($, "on");
  await $.tool.call({ tool: "Skill", skill: "decide:resolve-questions" });

  expect(w.calls).toEqual([MODE_TOOL, MODE_TOOL]);
  expect(w.skills).toEqual([`decide:${VARIANT_SKILL.headless}`]);

  fx.mcp = "ok";

  await $.session.start(START);

  expect(w.calls).toEqual([MODE_TOOL, MODE_TOOL, MODE_TOOL]);
  expect(w.modes).toEqual([report("interactive"), report("headless")]);
});
