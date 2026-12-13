import { expect, test } from "claude-code/testing";
import { SITE_TEXT, SPACER } from "../../test/support/boxes.ts";
import { G, R, X, Y } from "../../test/support/colors.ts";
import { drawn, rabbit } from "../../test/support/draw.ts";
import { ALL_REASONS, DONE, endOf, MEASURED, OTHER_REASONS, START } from "../../test/support/inputs.ts";
import { ROOMY, SITE } from "../../test/support/sites.ts";
import { line, line7, lineNoContext, NO7 } from "../../test/support/status.ts";
import { FILES, usage, world } from "../../test/support/world.ts";
import type { State } from "../../test/support/world.ts";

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

  await $.session.measure(MEASURED);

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
  expect(w.logs.length).toBeGreaterThan(0);
  expect(w.logs.every((text) => text.startsWith("refreshing the status line failed: "))).toBe(true);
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

    expect(await rabbit(ui)).toEqual({ text: `\u{1F407} ${remaining}`, color });

    await $.turn.complete(DONE);

    await w.clock.settle();

    expect(await rabbit(ui)).toEqual({ text: `\u{1F407} ${remaining}`, color });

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

  await $.session.measure(MEASURED);

  expect(w.runs.length).toBe(2);
});

test("a refused coderabbit run shows nothing and is not retried before 30 ticks", async ($, on) => {
  const w = world(on, { context: { percent: 42 }, five: 85, rabbit: usage(2), refuse: true });

  await $.session.start(START);

  const ui = await $.ui.mount(SITE);

  await $.turn.complete(DONE);

  await w.clock.settle();

  expect(w.runs.length).toBe(1);

  expect(await rabbit(ui)).toBeUndefined();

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

  expect(await rabbit(ui)).toEqual({ text: "\u{1F407} 2", color: undefined });

  state.cwd = "/other";

  await w.clock.advance(10_000);

  expect(await rabbit(ui)).toBeUndefined();

  expect(w.seen.at(-1)).toBe(`${R}\u{1F4C2} other${X} | ${G}\u{1F5C3}\u{FE0F} 42%${X} | ${Y}\u{1F554} 85%${X}${NO7}`);

  await $.turn.complete(DONE);

  await w.clock.settle();

  expect(w.runs.length).toBe(2);
  expect(w.runs[1]?.init).toMatchObject({ cwd: "/other" });

  expect(await rabbit(ui)).toEqual({ text: "\u{1F407} 2", color: undefined });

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

    expect(await rabbit(ui)).toEqual({ text: "\u{1F407} 2", color: undefined });

    expect(w.runs.length).toBe(1);

    state.cwd = cwd;
    state.files = files;

    await w.clock.advance(10_000);

    expect(await rabbit(ui)).toEqual({ text: "\u{1F407} 2", color: undefined });

    await $.turn.complete(DONE);

    expect(w.runs.length).toBe(1);

    state.rabbit = usage(1);

    await w.clock.advance(50_000);

    await $.turn.complete(DONE);

    await w.clock.settle();

    expect(w.runs.length).toBe(2);
    expect(w.runs[1]?.init).toMatchObject({ cwd, timeoutMs: 4000 });

    expect(await rabbit(ui)).toEqual({ text: "\u{1F407} 1", color: undefined });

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

  expect(await rabbit(ui)).toEqual({ text: "\u{1F407} 2", color: undefined });

  state.cwd = "/other";

  await w.clock.advance(10_000);

  expect(await rabbit(ui)).toBeUndefined();

  await $.turn.complete(DONE);

  await w.clock.settle();

  expect(w.runs.length).toBe(2);
  expect(w.runs[1]?.init).toMatchObject({ cwd: "/other" });

  expect(await rabbit(ui)).toEqual({ text: "\u{1F407} 2", color: undefined });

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

  expect(await rabbit(ui)).toEqual({ text: "\u{1F407} 2", color: undefined });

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

  expect(await rabbit(ui)).toEqual({ text: "\u{1F407} 1", color: undefined });

  await ui.unmount();
});

test("session.end and the next session.start drop the CodeRabbit value and ask again", async ($, on) => {
  const state: State = { context: { percent: 42 }, five: 85, rabbit: usage(2) };
  const w = world(on, state);

  await $.session.start(START);

  const ui = await $.ui.mount(SITE);

  await $.turn.complete(DONE);

  await w.clock.settle();

  expect(await rabbit(ui)).toEqual({ text: "\u{1F407} 2", color: undefined });

  await $.session.end(endOf("clear"));

  state.rabbit = usage(3);

  await $.session.start(START);

  await w.clock.settle();

  expect(await rabbit(ui)).toEqual({ text: "\u{1F407} 3", color: undefined });

  expect(w.runs.length).toBe(2);

  await ui.unmount();
});

for (const reason of ALL_REASONS) {
  test(`session.end (${reason}) alone drops the CodeRabbit value`, async ($, on) => {
    const w = world(on, { context: { percent: 42 }, five: 85, rabbit: usage(2) });

    await $.session.start(START);

    const ui = await $.ui.mount(SITE);

    await $.turn.complete(DONE);

    await w.clock.settle();

    expect(await rabbit(ui)).toEqual({ text: "\u{1F407} 2", color: undefined });

    await $.session.end(endOf(reason));

    await w.clock.settle();

    await ui.unmount();

    const next = await $.ui.mount(SITE);

    expect(await rabbit(next)).toBeUndefined();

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

  expect(await rabbit(ui)).toEqual({ text: "\u{1F407} 2", color: undefined });

  await ui.unmount();
});

for (const reason of ALL_REASONS) {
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

    expect(await rabbit(ui)).toBeUndefined();

    await ui.unmount();
  });
}

test("a non-interactive session never runs coderabbit", async ($, on) => {
  const w = world(on, { context: { percent: 42 }, five: 85, rabbit: usage(2) });

  await $.session.start({ ...START, isInteractive: false });

  await $.turn.complete(DONE);

  await $.session.measure(MEASURED);

  expect(w.runs.length).toBe(0);
});

test("without the coderabbit binary nothing runs and the line stays plain", async ($, on) => {
  const w = world(on, { context: { percent: 42 }, five: 85 });

  await $.session.start(START);

  const ui = await $.ui.mount(SITE);

  await $.turn.complete(DONE);

  await w.clock.settle();

  expect(w.runs.length).toBe(0);

  expect(await rabbit(ui)).toBeUndefined();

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

  expect(await rabbit(ui)).toEqual({ text: "\u{1F407} 2", color: undefined });

  await $.session.end(endOf("clear"));

  await w.clock.settle();

  expect(w.runs.length).toBe(1);

  expect(await rabbit(ui)).toBeUndefined();

  await $.turn.complete(DONE);

  await w.clock.settle();

  expect(w.runs.length).toBe(2);

  expect(await rabbit(ui)).toEqual({ text: "\u{1F407} 2", color: undefined });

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

test("a roomy view (maxRows 5, columns 200) still draws one plain text line", async ($, on) => {
  const w = world(on, { context: { percent: 42 }, five: 85, seven: 95 });

  await $.session.start(START);

  const ui = await $.ui.mount(ROOMY);

  await w.clock.settle();

  expect(await drawn(ui)).toEqual(SITE_TEXT);

  expect(w.seen.at(-1)).toBe(line7(85, Y, 95, R));

  await ui.unmount();
});

const roomyRabbitRows: Array<[number, object]> = [
  [0, { type: "Text", props: { color: "red" }, children: ["\u{1F407} 0"] }],
  [2, { type: "Text", children: ["\u{1F407} 2"] }],
];

for (const [remaining, rabbitNode] of roomyRabbitRows) {
  test(`a roomy view with the CodeRabbit value ${remaining} draws the text line, a spacer and the rabbit text in one row`, async ($, on) => {
    const w = world(on, { context: { percent: 42 }, five: 85, seven: 95, rabbit: usage(remaining) });

    await $.session.start(START);

    const ui = await $.ui.mount(ROOMY);

    await w.clock.settle();

    const row = await drawn(ui);

    expect(row).toMatchObject({ type: "Box", props: { flexDirection: "row" } });
    expect(row?.children).toEqual([SITE_TEXT, SPACER, rabbitNode]);

    await ui.unmount();
  });
}

const CTX_GLYPH = "\u{1F5C3}\u{FE0F}";
const FIVE_GLYPH = "\u{1F554}";
const SEVEN_GLYPH = "\u{1F5D3}\u{FE0F}";

test("compact tool listed: no StatusLine text shows the context field, the other fields stay", async ($, on) => {
  const w = world(on, { context: { percent: 42 }, five: 85, compact: true });

  await $.session.start(START);

  await $.ui.mount(SITE);

  await w.clock.settle();

  expect(w.seen.at(-1)).toBe(lineNoContext(85, Y));

  for (const text of w.seen.map(String)) {
    expect(text).not.toContain(CTX_GLYPH);
  }

  expect(String(w.seen.at(-1))).toContain(FIVE_GLYPH);
  expect(String(w.seen.at(-1))).toContain(SEVEN_GLYPH);
});

test("compact tool not listed: the line keeps the context field (contrast row)", async ($, on) => {
  const w = world(on, { context: { percent: 42 }, five: 85 });

  await $.session.start(START);

  await $.ui.mount(SITE);

  await w.clock.settle();

  expect(w.seen.at(-1)).toBe(line(85, Y));
  expect(String(w.seen.at(-1))).toContain(`${CTX_GLYPH} 42%`);
});

test("compact tool appearing and vanishing mid-session flips the field at the next 10 s tick", async ($, on) => {
  const state: State = { context: { percent: 42 }, five: 85, compact: false };
  const w = world(on, state);

  await $.session.start(START);

  await $.ui.mount(SITE);

  await w.clock.settle();

  expect(w.seen.at(-1)).toBe(line(85, Y));

  const before = w.counts.invalidate;

  state.compact = true;

  await w.clock.advance(10_000);

  expect(w.seen.at(-1)).toBe(lineNoContext(85, Y));
  expect(w.counts.invalidate).toBeGreaterThan(before);

  const mid = w.counts.invalidate;

  state.compact = false;

  await w.clock.advance(10_000);

  expect(w.seen.at(-1)).toBe(line(85, Y));
  expect(w.counts.invalidate).toBeGreaterThan(mid);
});

test("a refused tool.list shows the context field and leaves a debug line", async ($, on) => {
  const w = world(on, { context: { percent: 42 }, five: 85, compact: true, toolsFail: true });

  await $.session.start(START);

  await $.ui.mount(SITE);

  await w.clock.settle();

  expect(w.seen.at(-1)).toBe(line(85, Y));
  expect(w.logs.some((text) => text.startsWith("listing the tools failed"))).toBe(true);
});

const lookAlikes: Array<[string, Array<string>]> = [
  ["bare compact", ["compact"]],
  ["another plugin's compact", ["mcp__other__compact"]],
];

for (const [label, others] of lookAlikes) {
  test(`compact look-alike (${label}) does not hide the context field`, async ($, on) => {
    const w = world(on, { context: { percent: 42 }, five: 85, others });

    await $.session.start(START);

    await $.ui.mount(SITE);

    await w.clock.settle();

    expect(w.seen.at(-1)).toBe(line(85, Y));
  });
}

test("tool.list is read once per refresh, not per render", async ($, on) => {
  const w = world(on, { context: { percent: 42 }, five: 85, compact: true });

  await $.session.start(START);

  await $.ui.mount(SITE);

  await w.clock.settle();

  const before = w.counts.tools;

  await w.clock.advance(10_000);

  expect(w.counts.tools - before).toBe(1);
});
