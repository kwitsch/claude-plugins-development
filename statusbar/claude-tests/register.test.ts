import { expect, mock, test } from "claude-code/testing";
import type { Mounted } from "claude-code/testing";

type On = Parameters<typeof mock.clock>[0];

const R = "\u001b[0;31m";
const G = "\u001b[0;32m";
const Y = "\u001b[0;33m";
const X = "\u001b[0m";
const SITE = { plugin: "statusbar", component: "StatusLine", props: { text: "cmd" }, surface: "terminal" };
const START = { source: "startup", cwd: "/proj", surface: "terminal", isInteractive: true };
const D7 = "\u{1F5D3}\u{FE0F}";
const NO7 = ` | ${D7} 0%`;
const line = (five: number, color: string) => `\u{1F4C2} proj | ⎇ main | ${G}\u{1F5C3}\u{FE0F} 42%${X} | ${color}\u{1F554} ${five}%${X}${NO7}`;

const DONE = { turnId: "t1", reason: "answer", answer: "Done.", durationMs: 1, isAborted: false };
const END = { reason: "clear", sessionId: "s", resume: { id: "s" } };
const endOf = (reason: string) => ({ reason, sessionId: "s", resume: { id: "s" } });
const OTHER_REASONS = ["resume", "logout", "prompt_input_exit", "other"];
const line7 = (five: number, fiveColor: string, seven: number, sevenColor: string) => `\u{1F4C2} proj | ⎇ main | ${G}\u{1F5C3}\u{FE0F} 42%${X} | ${fiveColor}\u{1F554} ${five}%${X} | ${sevenColor}${D7} ${seven}%${X}`;
const FILES = { "/proj/.git/HEAD": "ref: refs/heads/main\n" } satisfies Record<string, string>;

type Answer = { exitCode: number; stdout: string };

type State = {
  context: { tokens?: number; window?: number; percent?: number };
  five?: number;
  seven?: number;
  fail?: boolean;
  hold?: Promise<void>;
  cwd?: string;
  files?: Record<string, string>;
  rabbit?: Answer;
  refuse?: boolean;
  runHold?: Promise<void>;
  envFail?: boolean;
  statFail?: boolean;
};

type Run = { argv: Array<string>; init: unknown };

type Site = { find(q: { type: string; text: RegExp }): Promise<{ props: { color?: unknown }; children: Array<unknown> } | undefined> };

type Drawn = { type: string; props?: object; children?: Array<unknown> };

const usage = (remaining: number): Answer => ({ exitCode: 0, stdout: JSON.stringify({ type: "status", phase: "usage", includedReviews: { state: "available", limit: 3, remaining } }) });

const rabbit = async (ui: Site, _seen: Array<unknown>) => {
  const node = await ui.find({ type: "Text", text: /\u{1F407}/u });

  return node === undefined ? undefined : { text: node.children.join(""), color: node.props.color };
};

const isDrawn = (v: unknown): v is Drawn => typeof v === "object" && v !== null && "type" in v && typeof v.type === "string";

const tree = (v: Drawn): Drawn => {
  const node: Drawn = { type: v.type };

  if (v.props !== undefined && Object.keys(v.props).length > 0) {
    expect(Object.values(v.props).filter((x) => x === undefined)).toEqual([]);

    node.props = v.props;
  }

  const kids = (v.children ?? []).map((c) => (isDrawn(c) ? tree(c) : c));

  if (kids.length > 0) {
    node.children = kids;
  }

  return node;
};

const drawn = async (ui: Mounted) => {
  const row = await ui.drawn();

  return isDrawn(row) ? tree(row) : undefined;
};

const BOXED = { ...SITE, props: { text: "cmd", maxRows: 5, columns: 200 } };
const sized = (props: Record<string, number>) => ({ ...SITE, props: { text: "cmd", ...props } });

const cell = (text: string, color?: string) => ({
  type: "Box",
  props: color === undefined ? { borderStyle: "round" } : { borderStyle: "round", borderColor: color },
  children: [{ type: "Text", props: color === undefined ? { wrap: "truncate-end" } : { color, wrap: "truncate-end" }, children: [text] }],
});

const SPACER = { type: "Box", props: { flexGrow: 1 } };
const FIELDS = [cell("\u{1F4C2} proj"), cell("\u{2387} main"), cell("\u{1F5C3}\u{FE0F} 42%", "green"), cell("\u{1F554} 85%", "yellow"), cell(`${D7} 95%`, "red")];
const BOXED_STATE: State = { context: { percent: 42 }, five: 85, seven: 95 };
const BORDER = 2;
const COLUMNS = { folder: 9, branch: 9, context: 10, fiveHour: 8, sevenDay: 10 };
const W = COLUMNS.folder + COLUMNS.branch + COLUMNS.context + COLUMNS.fiveHour + COLUMNS.sevenDay;
const RABBIT_2_COLUMNS = 2 + 1 + 1 + BORDER;
const WR = W + RABBIT_2_COLUMNS;
const SITE_TEXT = { type: "Text", children: ["site"] };

function stubs(on: On, state: State) {
  const seen: Array<unknown> = [];
  const counts = { invalidate: 0, usage: 0 };
  const runs: Array<Run> = [];
  const files = () => new Map(Object.entries(state.files ?? FILES));

  on("session.cwd", () => ({ value: state.cwd ?? "/proj" }));

  on("fs.exists", (_$, e) => {
    const p = String(e.path);
    const f = files();

    return { value: f.has(p) || [...f.keys()].some((k) => k.startsWith(`${p}/`)) };
  });

  on("fs.read", (_$, e) => {
    const p = String(e.path);
    const text = files().get(p);

    return text === undefined ? { deny: "ENOENT" } : { value: text };
  });

  on("fs.stat", (_$, e) => state.statFail ? { deny: "refused" } : (state.rabbit !== undefined && e.path === "/bin/coderabbit" ? { value: { kind: "file", size: 1, mtimeMs: 0 } } : { deny: "ENOENT" }));

  on("env.get", (_$, e) => (state.envFail ? { deny: "refused" } : { value: e.name === "PATH" ? "/bin" : e.name === "HOME" ? "/home/u" : undefined }));

  on("process.run", async (_$, e) => {
    runs.push({ argv: Array.isArray(e.argv) ? e.argv.map(String) : [], init: e.init });

    await state.runHold;

    return state.refuse || state.rabbit === undefined ? { deny: "refused" } : { value: { ...state.rabbit, stderr: "" } };
  });

  on("session.usage", async () => {
    counts.usage++;

    const answer = {
      context: { ...state.context },
      rateLimits: [
        ...(state.five === undefined ? [] : [{ kind: "five_hour", percentUsed: state.five }]),
        ...(state.seven === undefined ? [] : [{ kind: "seven_day", percentUsed: state.seven }]),
      ],
    };

    await state.hold;

    if (state.fail) {
      return { deny: "refused" };
    }

    return { value: answer };
  });

  on("ui.invalidate", (_$, e, next) => {
    counts.invalidate++;

    return next(e);
  });

  on("ui.render", (_$, e) => {
    const text = typeof e.props === "object" && e.props !== null && "text" in e.props ? e.props.text : undefined;

    seen.push(text);

    return { type: "Text", props: {}, children: ["site"] };
  });

  on("session.start", () => ({ cwd: "/proj" }));

  on("turn.complete", () => ({ text: "" }));

  on("session.measure", (_$, e) => ({ changed: e.changed }));

  on("session.end", (_$, e) => ({ sessionId: e.sessionId }));

  return { seen, counts, runs };
}

function world(on: On, state: State) {
  return { clock: mock.clock(on), ...stubs(on, state) };
}

test("after session.start the StatusLine site shows the mod's line in place of the command's output", async ($, on) => {
  const w = world(on, { context: { percent: 42 }, five: 85 });

  await $.session.start(START);

  await $.ui.mount(SITE);

  await w.clock.settle();

  expect(w.seen.at(-1)).toBe(line(85, Y));
});

test("before the first usage answer the site passes the command's output through", async ($, on) => {
  let release!: () => void;

  const hold = new Promise<void>((r) => {
    release = r;
  });

  const w = world(on, { context: { percent: 42 }, five: 85, hold });
  const started = $.session.start(START);

  await w.clock.settle();

  await $.ui.mount(SITE);

  expect(w.seen).toEqual(["cmd"]);

  release();

  await started;

  await w.clock.settle();

  expect(w.seen.at(-1)).toBe(line(85, Y));
});

test("the 10 s timer redraws a changed 5h figure without any turn.complete", async ($, on) => {
  const state: State = { context: { percent: 42 }, five: 85 };
  const w = world(on, state);

  await $.session.start(START);

  await $.ui.mount(SITE);

  await w.clock.settle();

  state.five = 95;

  await w.clock.advance(9999);

  expect(w.seen.at(-1)).toBe(line(85, Y));

  await w.clock.advance(1);

  expect(w.seen.at(-1)).toBe(line(95, R));
});

test("turn.complete redraws after a usage change", async ($, on) => {
  const state: State = { context: { percent: 42 }, five: 85 };
  const w = world(on, state);

  await $.session.start(START);

  await $.ui.mount(SITE);

  state.five = 79;

  expect(await $.turn.complete(DONE)).toEqual({ text: "" });

  await w.clock.settle();

  expect(w.seen.at(-1)).toBe(line(79, G));
});

test("session.measure redraws after a usage change", async ($, on) => {
  const state: State = { context: { percent: 42 }, five: 85 };
  const w = world(on, state);

  await $.session.start(START);

  await $.ui.mount(SITE);

  state.five = 90;

  await $.session.measure({ changed: ["rateLimits"] });

  await w.clock.settle();

  expect(w.seen.at(-1)).toBe(line(90, R));
});

test("unchanged usage invalidates nothing more, though every trigger reads it", async ($, on) => {
  const w = world(on, { context: { percent: 42 }, five: 85 });

  await $.session.start(START);

  await $.ui.mount(SITE);

  await w.clock.settle();

  const before = { ...w.counts };

  await $.turn.complete(DONE);

  await w.clock.advance(10_000);

  expect(w.counts.usage - before.usage).toBe(2);
  expect(w.counts.invalidate - before.invalidate).toBe(0);
});

test("a refused usage read does not throw and keeps the previous line", async ($, on) => {
  const state: State = { context: { percent: 42 }, five: 85 };
  const w = world(on, state);

  await $.session.start(START);

  await $.ui.mount(SITE);

  state.five = 95;
  state.fail = true;

  expect(await $.turn.complete(DONE)).toEqual({ text: "" });

  await w.clock.advance(10_000);

  expect(w.seen.at(-1)).toBe(line(85, Y));
});

test("a second session.start cancels the first timer: one tick per period", async ($, on) => {
  const w = world(on, { context: { percent: 42 }, five: 85 });

  await $.session.start(START);

  await $.session.start(START);

  await w.clock.settle();

  const before = w.counts.usage;

  await w.clock.advance(10_000);

  expect(w.counts.usage - before).toBe(1);
});

test("context falls back to tokens / window when percent is missing", async ($, on) => {
  const w = world(on, { context: { tokens: 50_000, window: 200_000 }, five: 85 });

  await $.session.start(START);

  await $.ui.mount(SITE);

  await w.clock.settle();

  expect(w.seen.at(-1)).toBe(`\u{1F4C2} proj | ⎇ main | ${G}\u{1F5C3}\u{FE0F} 25%${X} | ${Y}\u{1F554} 85%${X}${NO7}`);
});

test("an explicit context percent of 0 is kept, not replaced by tokens / window", async ($, on) => {
  const w = world(on, { context: { percent: 0, tokens: 50_000, window: 200_000 }, five: 85 });

  await $.session.start(START);

  await $.ui.mount(SITE);

  await w.clock.settle();

  expect(w.seen.at(-1)).toBe(`\u{1F4C2} proj | ⎇ main | ${G}\u{1F5C3}\u{FE0F} 0%${X} | ${Y}\u{1F554} 85%${X}${NO7}`);
});

for (const reason of OTHER_REASONS) {
  test(`session.end (${reason}) stops the timer, reads no usage and drops the line`, async ($, on) => {
    const w = world(on, { context: { percent: 42 }, five: 85 });

    await $.session.start(START);

    await w.clock.settle();

    const before = w.counts.usage;

    await $.session.end(endOf(reason));

    await w.clock.settle();

    expect(w.counts.usage).toBe(before);

    await w.clock.advance(10_000);

    expect(w.counts.usage).toBe(before);

    await $.ui.mount(SITE);

    await w.clock.settle();

    expect(w.seen.at(-1)).toBe("cmd");
  });
}

test("session.end (clear) redraws at once with the 7-day figure, reads usage once and keeps the timer ticking", async ($, on) => {
  const w = world(on, { context: { percent: 42 }, five: 85, seven: 95 });

  await $.session.start(START);

  await $.ui.mount(SITE);

  await w.clock.settle();

  const seenBefore = w.seen.length;
  const usageBefore = w.counts.usage;

  await $.session.end(endOf("clear"));

  await w.clock.settle();

  expect(w.counts.usage - usageBefore).toBe(1);
  expect(w.seen.slice(seenBefore).at(-1)).toBe(line7(85, Y, 95, R));

  await w.clock.advance(10_000);

  expect(w.counts.usage - usageBefore).toBe(2);
});

test("session.end (clear) whose usage read is refused leaves the command's text until the next tick", async ($, on) => {
  const state: State = { context: { percent: 42 }, five: 85, seven: 95 };
  const w = world(on, state);

  await $.session.start(START);

  await w.clock.settle();

  state.fail = true;

  await $.session.end(endOf("clear"));

  await $.ui.mount(SITE);

  await w.clock.settle();

  expect(w.seen.at(-1)).toBe("cmd");

  state.fail = false;

  await w.clock.advance(10_000);

  expect(w.seen.at(-1)).toBe(line7(85, Y, 95, R));
});

for (const reason of OTHER_REASONS) {
  test(`a refresh that began before session.end (${reason}) commits nothing`, async ($, on) => {
    let release!: () => void;

    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });

    const w = world(on, { context: { percent: 42 }, five: 85, hold });
    const started = $.session.start(START);

    await w.clock.settle();

    await $.session.end(endOf(reason));

    release();

    await started;

    await $.ui.mount(SITE);

    await w.clock.settle();

    expect(w.seen.at(-1)).toBe("cmd");
  });
}

test("a refresh that began before session.end (clear) commits nothing: the fresh line stays", async ($, on) => {
  let release!: () => void;

  const hold = new Promise<void>((resolve) => {
    release = resolve;
  });

  const state: State = { context: { percent: 42 }, five: 85, seven: 95, hold };
  const w = world(on, state);
  const started = $.session.start(START);

  await w.clock.settle();

  state.hold = undefined;
  state.five = 10;
  state.seven = 20;

  await $.session.end(endOf("clear"));

  await $.ui.mount(SITE);

  expect(w.seen.at(-1)).toBe(line7(10, G, 20, G));

  release();

  await started;

  await w.clock.settle();

  expect(w.seen.at(-1)).toBe(line7(10, G, 20, G));
});

const rabbitRows: Array<[number, string | undefined]> = [
  [1, undefined],
  [0, "red"],
];

for (const [remaining, color] of rabbitRows) {
  test(`after session.start the line shows the CodeRabbit allowance ${remaining} (color ${String(color)}) and a turn.complete does not ask again`, async ($, on) => {
    const w = world(on, { context: { percent: 42 }, five: 85, rabbit: usage(remaining) });

    await $.session.start(START);

    const ui = await $.ui.mount(SITE);

    await w.clock.settle();

    expect(await rabbit(ui, w.seen)).toEqual({ text: `\u{1F407} ${remaining}`, color });

    await $.turn.complete(DONE);

    await w.clock.settle();

    expect(await rabbit(ui, w.seen)).toEqual({ text: `\u{1F407} ${remaining}`, color });

    expect(w.runs.length).toBe(1);
    expect(w.runs[0]?.argv).toEqual(["/bin/coderabbit", "usage", "--agent"]);
    expect(w.runs[0]?.init).toMatchObject({ cwd: "/proj", timeoutMs: 4000 });

    await ui.unmount();
  });
}

test("the 10 s timer alone never runs coderabbit again: only session.start and later hooks do", async ($, on) => {
  const w = world(on, { context: { percent: 42 }, five: 85, rabbit: usage(2) });

  await $.session.start(START);

  expect(w.runs.length).toBe(1);

  await w.clock.advance(120_000);

  expect(w.runs.length).toBe(1);

  await $.turn.complete(DONE);

  expect(w.runs.length).toBe(2);
});

test("coderabbit runs again only after 6 timer ticks", async ($, on) => {
  const w = world(on, { context: { percent: 42 }, five: 85, rabbit: usage(2) });

  await $.session.start(START);

  await $.turn.complete(DONE);

  expect(w.runs.length).toBe(1);

  await w.clock.advance(50_000);

  await $.turn.complete(DONE);

  expect(w.runs.length).toBe(1);

  await w.clock.advance(10_000);

  await $.session.measure({ changed: ["rateLimits"] });

  expect(w.runs.length).toBe(2);
});

test("a refused coderabbit run shows nothing and is not retried before 30 ticks", async ($, on) => {
  const w = world(on, { context: { percent: 42 }, five: 85, rabbit: usage(2), refuse: true });

  await $.session.start(START);

  const ui = await $.ui.mount(SITE);

  await $.turn.complete(DONE);

  await w.clock.settle();

  expect(w.runs.length).toBe(1);

  expect(await rabbit(ui, w.seen)).toBeUndefined();

  await w.clock.advance(290_000);

  await $.turn.complete(DONE);

  expect(w.runs.length).toBe(1);

  await w.clock.advance(10_000);

  await $.turn.complete(DONE);

  expect(w.runs.length).toBe(2);

  await ui.unmount();
});

test("a cwd change drops the CodeRabbit value and runs again at the next hook", async ($, on) => {
  const state: State = { context: { percent: 42 }, five: 85, rabbit: usage(2) };
  const w = world(on, state);

  await $.session.start(START);

  const ui = await $.ui.mount(SITE);

  await $.turn.complete(DONE);

  await w.clock.settle();

  expect(await rabbit(ui, w.seen)).toEqual({ text: "\u{1F407} 2", color: undefined });

  state.cwd = "/other";

  await w.clock.advance(10_000);

  expect(await rabbit(ui, w.seen)).toBeUndefined();

  expect(w.seen.at(-1)).toBe(`${R}\u{1F4C2} other${X} | ${G}\u{1F5C3}\u{FE0F} 42%${X} | ${Y}\u{1F554} 85%${X}${NO7}`);

  await $.turn.complete(DONE);

  await w.clock.settle();

  expect(w.runs.length).toBe(2);
  expect(w.runs[1]?.init).toMatchObject({ cwd: "/other" });

  expect(await rabbit(ui, w.seen)).toEqual({ text: "\u{1F407} 2", color: undefined });

  await ui.unmount();
});

test("a refused run after a cwd change is not retried before 30 ticks", async ($, on) => {
  const state: State = { context: { percent: 42 }, five: 85, rabbit: usage(2) };
  const w = world(on, state);

  await $.session.start(START);

  await $.turn.complete(DONE);

  state.cwd = "/other";
  state.refuse = true;

  await w.clock.advance(10_000);

  await $.turn.complete(DONE);

  expect(w.runs.length).toBe(2);

  await w.clock.advance(290_000);

  await $.turn.complete(DONE);

  expect(w.runs.length).toBe(2);

  await w.clock.advance(10_000);

  await $.turn.complete(DONE);

  expect(w.runs.length).toBe(3);
});

const WT_GITDIR = {
  "/proj/.git/worktrees/wt/HEAD": "ref: refs/heads/feat\n",
  "/proj/.git/worktrees/wt/commondir": "../..\n",
};

const sameRepoRows: Array<[string, string, Record<string, string>]> = [
  ["a nested linked worktree", "/proj/.claude/worktrees/wt", { ...FILES, ...WT_GITDIR, "/proj/.claude/worktrees/wt/.git": "gitdir: /proj/.git/worktrees/wt\n" }],
  ["a sibling linked worktree", "/wt", { ...FILES, ...WT_GITDIR, "/wt/.git": "gitdir: /proj/.git/worktrees/wt\n" }],
  ["a subdirectory", "/proj/src", FILES],
];

for (const [name, cwd, files] of sameRepoRows) {
  test(`a cwd change inside the same repository keeps the CodeRabbit value and does not poll: ${name}`, async ($, on) => {
    const state: State = { context: { percent: 42 }, five: 85, rabbit: usage(2) };
    const w = world(on, state);

    await $.session.start(START);

    const ui = await $.ui.mount(SITE);

    await $.turn.complete(DONE);

    await w.clock.settle();

    expect(await rabbit(ui, w.seen)).toEqual({ text: "\u{1F407} 2", color: undefined });

    expect(w.runs.length).toBe(1);

    state.cwd = cwd;
    state.files = files;

    await w.clock.advance(10_000);

    expect(await rabbit(ui, w.seen)).toEqual({ text: "\u{1F407} 2", color: undefined });

    await $.turn.complete(DONE);

    expect(w.runs.length).toBe(1);

    state.rabbit = usage(1);

    await w.clock.advance(50_000);

    await $.turn.complete(DONE);

    await w.clock.settle();

    expect(w.runs.length).toBe(2);
    expect(w.runs[1]?.init).toMatchObject({ cwd, timeoutMs: 4000 });

    expect(await rabbit(ui, w.seen)).toEqual({ text: "\u{1F407} 1", color: undefined });

    await ui.unmount();
  });
}

test("a cwd change from one git repository to another drops the value", async ($, on) => {
  const state: State = { context: { percent: 42 }, five: 85, rabbit: usage(2), files: { ...FILES, "/other/.git/HEAD": "ref: refs/heads/main\n" } };
  const w = world(on, state);

  await $.session.start(START);

  const ui = await $.ui.mount(SITE);

  await $.turn.complete(DONE);

  await w.clock.settle();

  expect(await rabbit(ui, w.seen)).toEqual({ text: "\u{1F407} 2", color: undefined });

  state.cwd = "/other";

  await w.clock.advance(10_000);

  expect(await rabbit(ui, w.seen)).toBeUndefined();

  await $.turn.complete(DONE);

  await w.clock.settle();

  expect(w.runs.length).toBe(2);
  expect(w.runs[1]?.init).toMatchObject({ cwd: "/other" });

  expect(await rabbit(ui, w.seen)).toEqual({ text: "\u{1F407} 2", color: undefined });

  await ui.unmount();
});

test("a poll that spans a cwd change inside the repository commits its value", async ($, on) => {
  let release!: () => void;

  const runHold = new Promise<void>((resolve) => {
    release = resolve;
  });

  const state: State = { context: { percent: 42 }, five: 85, rabbit: usage(2) };
  const w = world(on, state);

  await $.session.start(START);

  const ui = await $.ui.mount(SITE);

  await w.clock.settle();

  expect(w.runs.length).toBe(1);

  expect(await rabbit(ui, w.seen)).toEqual({ text: "\u{1F407} 2", color: undefined });

  await w.clock.advance(60_000);

  state.rabbit = usage(1);
  state.runHold = runHold;

  const turn = $.turn.complete(DONE);

  await w.clock.settle();

  expect(w.runs.length).toBe(2);

  state.cwd = "/proj/.claude/worktrees/wt";
  state.files = { ...FILES, ...WT_GITDIR, "/proj/.claude/worktrees/wt/.git": "gitdir: /proj/.git/worktrees/wt\n" };

  await w.clock.advance(10_000);

  release();

  await turn;

  await w.clock.settle();

  expect(await rabbit(ui, w.seen)).toEqual({ text: "\u{1F407} 1", color: undefined });

  await ui.unmount();
});

test("session.end and the next session.start drop the CodeRabbit value and ask again", async ($, on) => {
  const state: State = { context: { percent: 42 }, five: 85, rabbit: usage(2) };
  const w = world(on, state);

  await $.session.start(START);

  const ui = await $.ui.mount(SITE);

  await $.turn.complete(DONE);

  await w.clock.settle();

  expect(await rabbit(ui, w.seen)).toEqual({ text: "\u{1F407} 2", color: undefined });

  await $.session.end(END);

  state.rabbit = usage(3);

  await $.session.start(START);

  await w.clock.settle();

  expect(await rabbit(ui, w.seen)).toEqual({ text: "\u{1F407} 3", color: undefined });

  expect(w.runs.length).toBe(2);

  await ui.unmount();
});

for (const reason of ["clear", ...OTHER_REASONS]) {
  test(`session.end (${reason}) alone drops the CodeRabbit value`, async ($, on) => {
    const w = world(on, { context: { percent: 42 }, five: 85, rabbit: usage(2) });

    await $.session.start(START);

    const ui = await $.ui.mount(SITE);

    await $.turn.complete(DONE);

    await w.clock.settle();

    expect(await rabbit(ui, w.seen)).toEqual({ text: "\u{1F407} 2", color: undefined });

    await $.session.end(endOf(reason));

    await w.clock.settle();

    await ui.unmount();

    const next = await $.ui.mount(SITE);

    expect(await rabbit(next, w.seen)).toBeUndefined();

    await next.unmount();
  });
}

test("a non-zero exit keeps the previous CodeRabbit value", async ($, on) => {
  const state: State = { context: { percent: 42 }, five: 85, rabbit: usage(2) };
  const w = world(on, state);

  await $.session.start(START);

  const ui = await $.ui.mount(SITE);

  await $.turn.complete(DONE);

  await w.clock.settle();

  state.rabbit = { exitCode: 1, stdout: "" };

  await w.clock.advance(60_000);

  await $.turn.complete(DONE);

  await w.clock.settle();

  expect(w.runs.length).toBe(2);

  expect(await rabbit(ui, w.seen)).toEqual({ text: "\u{1F407} 2", color: undefined });

  await ui.unmount();
});

for (const reason of ["clear", ...OTHER_REASONS]) {
  test(`a coderabbit run that began before session.end (${reason}) commits nothing`, async ($, on) => {
    let release!: () => void;

    const runHold = new Promise<void>((resolve) => {
      release = resolve;
    });

    const state: State = { context: { percent: 42 }, five: 85, rabbit: usage(2) };
    const w = world(on, state);

    await $.session.start(START);

    const ui = await $.ui.mount(SITE);

    await $.session.end(endOf(reason));

    await $.session.start(START);

    await w.clock.advance(60_000);

    state.runHold = runHold;

    const turn = $.turn.complete(DONE);

    await w.clock.settle();

    expect(w.runs.length).toBe(3);

    await $.session.end(endOf(reason));

    state.runHold = undefined;

    state.rabbit = undefined;

    await $.session.start(START);

    release();

    await turn;

    await w.clock.settle();

    expect(await rabbit(ui, w.seen)).toBeUndefined();

    await ui.unmount();
  });
}

test("a non-interactive session never runs coderabbit", async ($, on) => {
  const w = world(on, { context: { percent: 42 }, five: 85, rabbit: usage(2) });

  await $.session.start({ ...START, isInteractive: false });

  await $.turn.complete(DONE);

  await $.session.measure({ changed: ["rateLimits"] });

  expect(w.runs.length).toBe(0);
});

test("without the coderabbit binary nothing runs and the line stays plain", async ($, on) => {
  const w = world(on, { context: { percent: 42 }, five: 85 });

  await $.session.start(START);

  const ui = await $.ui.mount(SITE);

  await $.turn.complete(DONE);

  await w.clock.settle();

  expect(w.runs.length).toBe(0);

  expect(await rabbit(ui, w.seen)).toBeUndefined();

  expect(w.seen.at(-1)).toBe(line(85, Y));

  await ui.unmount();
});

test("in a linked worktree the folder is the main checkout and the branch carries the tree", async ($, on) => {
  const w = world(on, {
    context: { percent: 42 },
    five: 85,
    cwd: "/wt",
    files: {
      "/wt/.git": "gitdir: /main/repo/.git/worktrees/wt\n",
      "/main/repo/.git/worktrees/wt/HEAD": "ref: refs/heads/feat\n",
      "/main/repo/.git/worktrees/wt/commondir": "../..\n",
    },
  });

  await $.session.start(START);

  await $.ui.mount(SITE);

  await w.clock.settle();

  expect(w.seen.at(-1)).toBe(`\u{1F4C2} repo | \u{1F333} \u{2387} feat | ${G}\u{1F5C3}\u{FE0F} 42%${X} | ${Y}\u{1F554} 85%${X}${NO7}`);
});

for (const reason of OTHER_REASONS) {
  test(`without a session.start after session.end (${reason}) the next hooks re-arm the timer and polling continues`, async ($, on) => {
    const w = world(on, { context: { percent: 42 }, five: 85, rabbit: usage(2) });

    await $.session.start(START);

    expect(w.runs.length).toBe(1);

    await $.session.end(endOf(reason));

    await $.turn.complete(DONE);

    expect(w.runs.length).toBe(2);

    await w.clock.settle();

    const before = w.counts.usage;

    await w.clock.advance(10_000);

    expect(w.counts.usage - before).toBe(1);

    await w.clock.advance(50_000);

    await $.turn.complete(DONE);

    expect(w.runs.length).toBe(3);
  });
}

test("a clear end resolves and draws the line with the normal clock", async ($, on) => {
  const w = world(on, { context: { percent: 42 }, five: 85, seven: 95 });

  await $.session.start(START);

  await $.session.end(endOf("clear"));

  await $.ui.mount(SITE);

  await w.clock.settle();

  expect(w.seen.at(-1)).toBe(line7(85, Y, 95, R));
});

test("session.end (clear) polls no CodeRabbit and drops its value; the next turn.complete asks once", async ($, on) => {
  const w = world(on, { context: { percent: 42 }, five: 85, rabbit: usage(2) });

  await $.session.start(START);

  const ui = await $.ui.mount(SITE);

  await w.clock.settle();

  expect(w.runs.length).toBe(1);

  expect(await rabbit(ui, w.seen)).toEqual({ text: "\u{1F407} 2", color: undefined });

  await $.session.end(endOf("clear"));

  await w.clock.settle();

  expect(w.runs.length).toBe(1);

  expect(await rabbit(ui, w.seen)).toBeUndefined();

  await $.turn.complete(DONE);

  await w.clock.settle();

  expect(w.runs.length).toBe(2);

  expect(await rabbit(ui, w.seen)).toEqual({ text: "\u{1F407} 2", color: undefined });

  await ui.unmount();
});

test("a cwd change makes the poll due although the previous directory gave no value", async ($, on) => {
  const state: State = { context: { percent: 42 }, five: 85, rabbit: { exitCode: 1, stdout: "" } };
  const w = world(on, state);

  await $.session.start(START);

  await $.turn.complete(DONE);

  expect(w.runs.length).toBe(1);

  state.cwd = "/other";
  state.rabbit = usage(2);

  await w.clock.advance(10_000);

  await $.turn.complete(DONE);

  expect(w.runs.length).toBe(2);
  expect(w.runs[1]?.init).toMatchObject({ cwd: "/other" });
});

test("a refused env read does not cache 'not installed': a later poll looks again", async ($, on) => {
  const state: State = { context: { percent: 42 }, five: 85, rabbit: usage(2), envFail: true };
  const w = world(on, state);

  await $.session.start(START);

  await $.turn.complete(DONE);

  expect(w.runs.length).toBe(0);

  state.envFail = false;

  await w.clock.advance(60_000);

  await $.turn.complete(DONE);

  expect(w.runs.length).toBe(1);
});

test("a refused stat does not cache 'not installed': a later poll looks again", async ($, on) => {
  const state: State = { context: { percent: 42 }, five: 85, rabbit: usage(2), statFail: true };
  const w = world(on, state);

  await $.session.start(START);

  await $.turn.complete(DONE);

  expect(w.runs.length).toBe(0);

  state.statFail = false;

  await w.clock.advance(60_000);

  await $.turn.complete(DONE);

  expect(w.runs.length).toBe(1);
});

test("after a clear end usage() still reports both figures: the real 7-day figure stays, never 0%, across a tick", async ($, on) => {
  const state: State = { context: { percent: 42 }, five: 85, seven: 95 };
  const w = world(on, state);

  await $.session.start(START);

  await w.clock.settle();

  await $.session.end(endOf("clear"));

  await $.ui.mount(SITE);

  await w.clock.settle();

  expect(w.seen.at(-1)).toBe(line7(85, Y, 95, R));

  state.five = 90;

  await w.clock.advance(10_000);

  expect(w.seen.at(-1)).toBe(line7(90, R, 95, R));
});

test("with 3 rows and the columns for them each field is drawn in its own outlined box, colored on text and border", async ($, on) => {
  const w = world(on, { ...BOXED_STATE });

  await $.session.start(START);

  const ui = await $.ui.mount(BOXED);

  await w.clock.settle();

  const row = await drawn(ui);

  expect(row).toMatchObject({ type: "Box", props: { flexDirection: "row" } });
  expect(row?.children).toEqual(FIELDS);

  await ui.unmount();
});

const boxedRabbitRows: Array<[number, string | undefined]> = [
  [0, "red"],
  [2, undefined],
];

for (const [remaining, color] of boxedRabbitRows) {
  test(`boxed: the CodeRabbit value ${remaining} gets its own box at the right edge (color ${String(color)})`, async ($, on) => {
    const w = world(on, { ...BOXED_STATE, rabbit: usage(remaining) });

    await $.session.start(START);

    const ui = await $.ui.mount(BOXED);

    await w.clock.settle();

    const row = await drawn(ui);

    expect(row).toMatchObject({ type: "Box", props: { flexDirection: "row" } });
    expect(row?.children).toEqual([...FIELDS, SPACER, cell(`\u{1F407} ${remaining}`, color)]);

    await ui.unmount();
  });
}

const ROW = { type: "Box", props: { flexDirection: "row" } };
const PLAIN = { type: "Text" };
const PLAIN_RABBIT = [SITE_TEXT, SPACER, { type: "Text", children: ["\u{1F407} 2"] }];
const BOXED_RABBIT = [...FIELDS, SPACER, cell("\u{1F407} 2")];

const edgeRows: Array<[string, Record<string, number>, Answer | undefined, object, Array<unknown>]> = [
  ["maxRows 2 draws the plain line", { maxRows: 2, columns: 200 }, undefined, PLAIN, ["site"]],
  ["maxRows 3 draws the boxes", { maxRows: 3, columns: 200 }, undefined, ROW, FIELDS],
  ["columns one short of the boxes draw the plain line", { maxRows: 5, columns: W - 1 }, undefined, PLAIN, ["site"]],
  ["columns exactly the boxes' width draw the boxes", { maxRows: 5, columns: W }, undefined, ROW, FIELDS],
  ["with CodeRabbit, columns one short draw the plain line and the rabbit row", { maxRows: 5, columns: WR - 1 }, usage(2), ROW, PLAIN_RABBIT],
  ["with CodeRabbit, columns exactly the boxes' width draw the boxes", { maxRows: 5, columns: WR }, usage(2), ROW, BOXED_RABBIT],
  ["maxRows 5 without columns draws the plain line", { maxRows: 5 }, undefined, PLAIN, ["site"]],
  ["columns without maxRows draw the plain line", { columns: 200 }, undefined, PLAIN, ["site"]],
  ["maxRows NaN draws the plain line", { maxRows: Number.NaN, columns: 200 }, undefined, PLAIN, ["site"]],
  ["columns Infinity draw the plain line", { maxRows: 5, columns: Number.POSITIVE_INFINITY }, undefined, PLAIN, ["site"]],
];

for (const [name, props, answer, shape, children] of edgeRows) {
  test(`boxed edge: ${name}`, async ($, on) => {
    const w = world(on, { ...BOXED_STATE, rabbit: answer });

    await $.session.start(START);

    const ui = await $.ui.mount(sized(props));

    await w.clock.settle();

    const row = await drawn(ui);

    expect(row).toMatchObject(shape);
    expect(row?.children).toEqual(children);

    await ui.unmount();
  });
}

const PROMPT_HINT = { plugin: "statusbar", component: "PromptHint", props: { isDraft: false, isWorking: false, hint: "auto mode on (shift+tab to cycle)" }, surface: "terminal" };
const hintSite = (isDraft: boolean, isWorking: boolean, surface: string) => ({ ...PROMPT_HINT, props: { ...PROMPT_HINT.props, isDraft, isWorking }, surface });

// The resolve-throw fallback (`next(e)` when `$.ui.resolve(e)` throws) is not tested here:
// the mod test kit cannot make `$.ui.resolve` throw for a mounted site.
const hintRows: Array<[string, boolean, boolean, string]> = [
  ["idle, terminal", false, false, "terminal"],
  ["typing a draft, terminal", true, false, "terminal"],
  ["a turn is running, terminal", false, true, "terminal"],
  ["idle, desktop", false, false, "desktop"],
  ["a turn is running, desktop", false, true, "desktop"],
];

for (const [name, isDraft, isWorking, surface] of hintRows) {
  test(`PromptHint: the hint row is an empty Box before any status line exists (${name})`, async ($, on) => {
    const w = world(on, { ...BOXED_STATE });

    const ui = await $.ui.mount(hintSite(isDraft, isWorking, surface));

    await w.clock.settle();

    expect(await drawn(ui)).toEqual({ type: "Box" });
    expect(w.seen).toEqual([]);

    await ui.unmount();
  });
}

for (const [name, isDraft, isWorking, surface] of hintRows) {
  test(`PromptHint: the hint row is an empty Box after session.start too (${name})`, async ($, on) => {
    const w = world(on, { ...BOXED_STATE });

    await $.session.start(START);

    const ui = await $.ui.mount(hintSite(isDraft, isWorking, surface));

    await w.clock.settle();

    expect(await drawn(ui)).toEqual({ type: "Box" });
    expect(w.seen).toEqual([]);

    await ui.unmount();
  });
}

test("PromptHint: hiding the hint row leaves the StatusLine site drawing the mod's line", async ($, on) => {
  const w = world(on, { ...BOXED_STATE });

  await $.session.start(START);

  const hint = await $.ui.mount(hintSite(false, false, "terminal"));
  const ui = await $.ui.mount(BOXED);

  await w.clock.settle();

  expect(await drawn(hint)).toEqual({ type: "Box" });
  expect((await drawn(ui))?.children).toEqual(FIELDS);

  await hint.unmount();
  await ui.unmount();
});
