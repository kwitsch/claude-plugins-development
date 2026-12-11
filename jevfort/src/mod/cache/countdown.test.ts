import { expect, mock, test } from "claude-code/testing";
import { overridable } from "../../../test/support/behaviors.ts";
import { CACHE_TTL } from "./cache.ts";
import { CACHE_COMPACT_WINDOW_MS as WINDOW_MS } from "./compact-due.ts";
import { START } from "../../../test/support/constants.ts";
import { usageAt } from "../../../test/support/engine.ts";
import type { Usage } from "../../../test/support/engine.ts";
import { answered } from "../../../test/support/turns.ts";
import { BAND, BENEATH } from "../../../test/support/ui.ts";
import type { Runner } from "../../../test/support/types.ts";
import type { Dict } from "../../../test/support/world.ts";

const EDGE = CACHE_TTL["1h"] - WINDOW_MS;

const usage1h: Usage = { model: "claude-opus-5-5", input_tokens: 5, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 900, cache_creation: { ephemeral_1h_input_tokens: 900 } };

const label = async (ui: { find(q: { type: string; text: RegExp }): Promise<{ children: Array<unknown> } | undefined> }) => (await ui.find({ type: "Text", text: /cache/ }))?.children[0];

const usage5m: Usage = { model: "claude-opus-5-5", input_tokens: 5, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 900, cache_creation: { ephemeral_5m_input_tokens: 900 } };
const warmRead: Usage = { model: "claude-opus-5-5", input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 900, cache_creation_input_tokens: 0 };
const cold: Usage = { input_tokens: 5, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 90_000, model: "claude-opus-5-5" };

test("a 1-hour cache write starts a 59-minute countdown", async ($, on) => {
  on("ui.render", () => BENEATH);

  const { clock } = chatSetup(on, 10);

  await $.session.start(START);

  const ui = await $.ui.mount(BAND);

  await respond($);

  await clock.settle();

  expect(await label(ui)).toBe(" cache 59m");

  await ui.unmount();
});

test("a 5-minute cache write starts a countdown of about 5 minutes", async ($, on) => {
  on("ui.render", () => BENEATH);

  const { clock, state } = chatSetup(on, 10);

  state.usage = usage5m;

  await $.session.start(START);

  const ui = await $.ui.mount(BAND);

  await respond($);

  await clock.settle();

  expect(await label(ui)).toMatch(/^ cache [45]m$/);

  await ui.unmount();
});

test("a warm read after the 5-minute lifetime shows the 1-hour lifetime", async ($, on) => {
  on("ui.render", () => BENEATH);

  const { clock, state } = chatSetup(on, 10);

  state.usage = usage5m;

  await $.session.start(START);

  const ui = await $.ui.mount(BAND);

  await respond($);

  await clock.advance(CACHE_TTL["5m"] + 1000);

  state.usage = warmRead;

  await respond($);

  await clock.settle();

  expect(await label(ui)).toBe(" cache 59m");

  await ui.unmount();
});

test("a 5-minute write over a warm 1-hour read keeps the 1-hour lifetime", async ($, on) => {
  on("ui.render", () => BENEATH);

  const { clock, state } = chatSetup(on, 10);

  await $.session.start(START);

  const ui = await $.ui.mount(BAND);

  await respond($);

  await clock.advance(6 * 60_000);

  state.usage = { ...warmRead, cache_creation: { ephemeral_5m_input_tokens: 5 } };

  await respond($);

  await clock.settle();

  expect(await label(ui)).toBe(" cache 59m");

  await ui.unmount();
});

const readShare = (read: number, input: number): Usage => ({ model: "claude-opus-5-5", input_tokens: input, output_tokens: 5, cache_read_input_tokens: read, cache_creation_input_tokens: 0 });

for (const [gap, expected] of [[4, /^ cache [45]m$/], [6, /^ cache 59m$/]] as const) {
  test(`a warm read ${gap} minutes after a 5-minute write keeps a countdown of ${expected.source.includes("59") ? "1 hour" : "5 minutes"}`, async ($, on) => {
    on("ui.render", () => BENEATH);

    const { clock, state } = chatSetup(on, 10);

    state.usage = usage5m;

    await $.session.start(START);

    const ui = await $.ui.mount(BAND);

    await respond($);

    await clock.advance(gap * 60_000);

    state.usage = warmRead;

    await respond($);

    await clock.settle();

    expect(await label(ui)).toMatch(expected);

    await ui.unmount();
  });
}

for (const [read, input, expected] of [[50, 50, /^ cache [45]m$/], [51, 49, /^ cache 59m$/]] as const) {
  test(`a warm read of ${read} of ${read + input} prompt tokens after a 5-minute write ${expected.source.includes("59") ? "is mostly cached" : "is not mostly cached"}`, async ($, on) => {
    on("ui.render", () => BENEATH);

    const { clock, state } = chatSetup(on, 10);

    state.usage = usage5m;

    await $.session.start(START);

    const ui = await $.ui.mount(BAND);

    await respond($);

    await clock.advance(6 * 60_000);

    state.usage = readShare(read, input);

    await respond($);

    await clock.settle();

    expect(await label(ui)).toMatch(expected);

    await ui.unmount();
  });
}

test("the countdown turns yellow at 21 minutes left, red at 6, and cyan once cold", async ($, on) => {
  on("ui.render", () => BENEATH);

  const { clock } = chatSetup(on, 10);

  await $.session.start(START);

  const ui = await $.ui.mount(BAND);

  await respond($);

  await clock.settle();

  const colour = async () => (await ui.find({ type: "Text", text: /cache/ }))?.props.color;

  expect(await colour()).toBeUndefined();

  await clock.advance(39 * 60_000);

  expect(await colour()).toBe("yellow");

  await clock.advance(15 * 60_000);

  expect(await colour()).toBe("red");

  await clock.advance(6 * 60_000);

  expect(await label(ui)).toBe(" cache cold");

  expect(await colour()).toBe("cyan");

  await ui.unmount();
});

test("usage that names no lifetime keeps the assumed 1-hour countdown", async ($, on) => {
  on("ui.render", () => BENEATH);

  const { clock, state } = chatSetup(on, 10);

  state.usage = cold;

  await $.session.start(START);

  const ui = await $.ui.mount(BAND);

  await respond($);

  await clock.advance(20 * 60_000);

  await clock.settle();

  const minutes = Number(/(\d+)m$/.exec(String(await label(ui)))?.[1]);

  expect(minutes >= 38).toBe(true);

  await ui.unmount();
});

async function respond($: Runner) {
  const stream = $.turn.step({ turnId: "t1", index: 0, model: "claude-opus-5-5", effort: "high", messageCount: 1 });

  let chunk = await stream.next();

  while (!chunk.done) {
    chunk = await stream.next();
  }

  await $.turn.complete({ turnId: "t1", reason: "answer", answer: "ok", durationMs: 1, isAborted: false });
}

function chatSetup(testOn: Parameters<typeof mock.clock>[0], percent: number, run: () => Dict | Promise<Dict> = () => ({ value: undefined }), wrapMocks = false) {
  const { on, mockOn, over } = overridable(testOn, wrapMocks);

  mock.store(mockOn, {});

  const clock = mock.clock(mockOn);
  const state = { compacts: 0, hold: false, held: [] as Array<() => void>, usage: usage1h };

  on("session.cwd", () => ({ value: "/proj" }));

  on("ui.status", () => ({ value: undefined }));

  on("tool.list", () => ({ value: [] }));

  on("session.start", async () => ({ cwd: START.cwd }));

  on("session.end", async () => ({ sessionId: "s1" }));

  on("turn.complete", async () => ({ text: "" }));

  on("turn.step", async function*(_$, e) {
    yield { kind: "stop", stopReason: "end_turn", usage: state.usage };

    return { turnId: e.turnId, index: e.index, answer: "ok", toolUses: [], stopReason: "end_turn", usage: state.usage };
  });

  on("session.usage", () => {
    const answer = { value: usageAt(percent) };

    return state.hold
      ? new Promise((resolve) => {
        state.held.push(() => resolve(answer));
      })
      : answer;
  });

  on("command.run", (_$, e, next) => {
    if (e.command !== "compact") {
      return next(e);
    }

    state.compacts++;

    return run();
  });

  return { clock, state, over };
}

for (const [percent, option, runs] of [[20, 20, 1], [19, 20, 0], [25, 30, 0], [25, undefined, 1], [20, undefined, 1], [19, undefined, 0], [90, 0, 0], [Number.NaN, 20, 0], [Number.POSITIVE_INFINITY, 20, 0]] as const) {
  test(`auto-compact at ${percent}% with autoCompactPercent ${option ?? "unset (default)"} runs /compact ${runs}x from 10 minutes before the cache expires`, { options: option === undefined ? {} : { autoCompactPercent: option } }, async ($, on) => {
    const { clock, state } = chatSetup(on, percent);

    await $.session.start(START);

    await respond($);

    await clock.advance(EDGE - 1);

    expect(state.compacts).toBe(0);

    await clock.advance(15_000);

    expect(state.compacts).toBe(runs);

    await clock.advance(CACHE_TTL["1h"] + 60_000);

    expect(state.compacts).toBe(runs);
  });
}

test("the tick at exactly 10 minutes left compacts, the tick one step before it does not", async ($, on) => {
  const { clock, state } = chatSetup(on, 70);

  await $.session.start(START);

  await respond($);

  await clock.advance(EDGE - 15_000);

  expect(state.compacts).toBe(0);

  await clock.advance(15_000);

  expect(state.compacts).toBe(1);
});

test("a turn that ends inside the window compacts on the next idle tick", async ($, on) => {
  const { clock, state } = chatSetup(on, 70);

  await $.session.start(START);

  await respond($);

  await clock.advance(EDGE - 60_000);

  await $.turn.step({ turnId: "t2", index: 0, model: "claude-opus-5-5", effort: "high", messageCount: 1 }).next();

  await clock.advance(5 * 60_000);

  expect(state.compacts).toBe(0);

  await $.turn.complete({ turnId: "t2", reason: "answer", answer: "ok", durationMs: 1, isAborted: false });

  await clock.advance(15_000);

  expect(state.compacts).toBe(1);
});

test("a turn that runs through the whole window ends on a cold cache and compacts once (cold fallback)", async ($, on) => {
  const { clock, state } = chatSetup(on, 70);

  await $.session.start(START);

  await respond($);

  await clock.advance(EDGE - 60_000);

  await $.turn.step({ turnId: "t2", index: 0, model: "claude-opus-5-5", effort: "high", messageCount: 1 }).next();

  await clock.advance(12 * 60_000);

  expect(state.compacts).toBe(0);

  await $.turn.complete({ turnId: "t2", reason: "answer", answer: "ok", durationMs: 1, isAborted: false });

  await clock.advance(15_000);

  expect(state.compacts).toBe(1);

  await clock.advance(10 * 60_000);

  expect(state.compacts).toBe(1);
});

test("a 5-minute lifetime has no window: no compaction after the reply, one once cold", async ($, on) => {
  const { clock, state } = chatSetup(on, 70);

  state.usage = usage5m;

  await $.session.start(START);

  await respond($);

  await clock.advance(CACHE_TTL["5m"] - 1);

  expect(state.compacts).toBe(0);

  await clock.advance(15_000);

  expect(state.compacts).toBe(1);

  await clock.advance(10 * 60_000);

  expect(state.compacts).toBe(1);
});

test("a response after an auto-compact opens a new cache period that compacts again", async ($, on) => {
  const { clock, state } = chatSetup(on, 70);

  await $.session.start(START);

  await respond($);

  await clock.advance(CACHE_TTL["1h"] + 60_000);

  expect(state.compacts).toBe(1);

  await respond($);

  await clock.advance(30 * 60_000);

  expect(state.compacts).toBe(1);

  await clock.advance(CACHE_TTL["1h"]);

  expect(state.compacts).toBe(2);
});

test("a repeated session.start (reload) replaces the cache tick instead of adding a second one", async ($, on) => {
  let reads = 0;
  const { clock, over } = chatSetup(on, 10);

  over("session.usage", (_$, e, next) => {
    reads++;

    return next(e);
  });

  await $.session.start(START);

  await $.session.start(START);

  await respond($);

  await clock.advance(CACHE_TTL["1h"] + 1000);

  const before = reads;

  await clock.advance(15_000);

  expect(reads - before).toBe(1);
});

test("a response that lands while the window tick reads the clock keeps the warm chat from being compacted", async ($, on) => {
  let armed = false;
  const { clock, state, over } = chatSetup(on, 70, undefined, true);

  over("clock.now", async (_$, e, next) => {
    if (armed) {
      armed = false;

      await respond($);
    }

    return next(e);
  });

  await $.session.start(START);

  await respond($);

  await clock.advance(EDGE - 5000);

  armed = true;

  await clock.advance(10_000);

  expect(armed).toBe(false);
  expect(state.compacts).toBe(0);
});

for (
  const [what, before, after, warmFor, during] of [
    ["a response on a cold cache", " cache cold", " cache 59m", CACHE_TTL["1h"] + 60_000, respond],
    ["a /clear on a warm cache", " cache 49m", undefined, 10 * 60_000, async ($) => {
      await $.session.end({ reason: "clear", sessionId: "s1", resume: { id: "s1" } });
    }],
  ] as const
) {
  test(`${what} during the tick's clock read keeps the fresh countdown on the band`, async ($, on) => {
    let armed = false;
    const { clock, over } = chatSetup(on, 10, undefined, true);

    over("clock.now", async (_$, e, next) => {
      if (armed) {
        armed = false;

        await during($);
      }

      return next(e);
    });

    on("ui.render", () => BENEATH);

    await $.session.start(START);

    const ui = await $.ui.mount(BAND);

    await respond($);

    await clock.advance(warmFor);

    expect(await label(ui)).toBe(before);

    armed = true;

    await clock.advance(15_000);

    expect(armed).toBe(false);

    expect(await label(ui)).toBe(after);

    await ui.unmount();
  });
}

for (
  const [what, reads, runs, during] of [
    ["two more ticks overlap it", 3, 1, async (_$, clock) => {
      await clock.advance(15_000);

      await clock.advance(15_000);
    }],
    ["a main-loop turn starts", 1, 0, async ($) => {
      await $.turn.step({ turnId: "t2", index: 0, model: "claude-haiku-5-5", effort: "high", messageCount: 1 }).next();
    }],
    ["the session is reset (/clear)", 1, 0, async ($) => {
      await $.session.end({ reason: "clear", sessionId: "s1", resume: { id: "s1" } });
    }],
  ] as const
) {
  test(`auto-compact runs /compact ${runs}x when ${what} during the window tick's fill read`, async ($, on) => {
    const { clock, state } = chatSetup(on, 70);

    await $.session.start(START);

    await respond($);

    await clock.advance(EDGE - 1000);

    state.hold = true;

    await clock.advance(2000);

    await during($, clock);

    expect(state.held.length).toBe(reads);

    for (const release of state.held.splice(0)) {
      release();
    }

    await clock.settle();

    expect(state.compacts).toBe(runs);
  });
}

test("a background subagent's step does not hold off auto-compact", async ($, on) => {
  const { clock, state } = chatSetup(on, 70);

  await $.session.start(START);

  await respond($);

  await $.turn.step({ turnId: "s1", index: 0, model: "claude-opus-5-5", effort: "high", messageCount: 1, agentId: "a1" }).next();

  await clock.advance(CACHE_TTL["1h"] + 60_000);

  await clock.advance(60_000);

  expect(state.compacts).toBe(1);
});

test("a subagent's response leaves the main loop's cache countdown alone", async ($, on) => {
  const { clock } = chatSetup(on, 10);

  on("ui.render", () => BENEATH);

  await $.session.start(START);

  const ui = await $.ui.mount(BAND);

  await respond($);

  await clock.advance(30 * 60_000);

  expect(await label(ui)).toBe(" cache 29m");

  const stream = $.turn.step({ turnId: "s1", index: 0, model: "claude-opus-5-5", effort: "high", messageCount: 1, agentId: "a1" });

  let chunk = await stream.next();

  while (!chunk.done) {
    chunk = await stream.next();
  }

  await clock.advance(15_000);

  expect(await label(ui)).toBe(" cache 29m");

  await ui.unmount();
});

test("a subagent's turn end leaves a running main-loop turn running: no auto-compact mid-turn", async ($, on) => {
  const { clock, state } = chatSetup(on, 70);

  await $.session.start(START);

  await respond($);

  await clock.advance(EDGE - 60_000);

  await $.turn.step({ turnId: "t2", index: 0, model: "claude-opus-5-5", effort: "high", messageCount: 1 }).next();

  await $.turn.complete(answered("a-t1", "ok", { agentId: "a1" }));

  await clock.advance(5 * 60_000);

  expect(state.compacts).toBe(0);
});

test("a /compact still queued behind the session is not issued again by the next ticks", async ($, on) => {
  const { clock, state } = chatSetup(on, 70, () => new Promise(() => {}));

  await $.session.start(START);

  await respond($);

  await clock.advance(CACHE_TTL["1h"] + 60_000);

  await clock.advance(10 * 60_000);

  expect(state.compacts).toBe(1);
});

test("a refused /compact is not tried again in the same cache period", async ($, on) => {
  const { clock, state } = chatSetup(on, 70, () => ({ deny: "no command named /compact" }));

  await $.session.start(START);

  await respond($);

  await clock.advance(CACHE_TTL["1h"] + 60_000);

  await clock.advance(10 * 60_000);

  expect(state.compacts).toBe(1);
});

test("an auto-compact that ran clears the countdown, and the old window does not compact the new chat", async ($, on) => {
  const { clock, state } = chatSetup(on, 70);

  on("ui.render", () => BENEATH);

  await $.session.start(START);

  const ui = await $.ui.mount(BAND);

  await respond($);

  await clock.advance(30_000);

  expect(await label(ui)).toMatch(/^ cache \d+m$/);

  await clock.advance(EDGE - 30_000);

  expect(state.compacts).toBe(1);

  expect(await label(ui)).toBeUndefined();

  await clock.advance(CACHE_TTL["1h"]);

  expect(state.compacts).toBe(1);

  await ui.unmount();
});

test("a response that lands while the auto-compact runs keeps its new countdown", async ($, on) => {
  const release: Array<() => void> = [];

  const { clock, state } = chatSetup(on, 70, () =>
    new Promise((resolve) => {
      release.push(() => resolve({ value: undefined }));
    }));

  on("ui.render", () => BENEATH);

  await $.session.start(START);

  const ui = await $.ui.mount(BAND);

  await respond($);

  await clock.advance(EDGE + 30_000);

  expect(state.compacts).toBe(1);

  await respond($);

  release.forEach((fn) => fn());

  await clock.advance(30_000);

  expect(await label(ui)).toMatch(/^ cache \d+m$/);

  await ui.unmount();
});

test("the countdown sits above another plugin's band while the effort row is hidden", { options: { routing: false } }, async ($, on) => {
  const { clock } = chatSetup(on, 10);

  on("ui.render", () => BENEATH);

  await $.session.start(START);

  const ui = await $.ui.mount(BAND);

  expect(await ui.find({ type: "Text", text: "beneath" })).toBeDefined();

  expect(await label(ui)).toBeUndefined();

  await respond($);

  await clock.settle();

  expect(await label(ui)).toBe(" cache 59m");

  expect(await ui.find({ type: "Text", text: "beneath" })).toBeDefined();

  await ui.unmount();
});

test("a /clear (session.end, no session.start follows) starts the countdown over", async ($, on) => {
  const { clock, state } = chatSetup(on, 70);

  on("ui.render", () => BENEATH);

  await $.session.start(START);

  const ui = await $.ui.mount(BAND);

  await respond($);

  await clock.settle();

  expect(await label(ui)).toBe(" cache 59m");

  await $.session.end({ reason: "clear", sessionId: "s1", resume: { id: "s1" } });

  await clock.settle();

  expect(await label(ui)).toBeUndefined();

  await clock.advance(CACHE_TTL["1h"] + 120_000);

  expect(state.compacts).toBe(0);

  await ui.unmount();
});

test("a session.start (reload) after a response starts the countdown over", async ($, on) => {
  const { clock, state } = chatSetup(on, 70);

  on("ui.render", () => BENEATH);

  await $.session.start(START);

  const ui = await $.ui.mount(BAND);

  await respond($);

  await clock.settle();

  expect(await label(ui)).toBe(" cache 59m");

  await $.session.start(START);

  await clock.settle();

  expect(await label(ui)).toBeUndefined();

  await clock.advance(CACHE_TTL["1h"] + 120_000);

  expect(state.compacts).toBe(0);

  await ui.unmount();
});

test("a failing clock read never fails the model step", async ($, on) => {
  on("tool.list", () => ({ value: [] }));

  on("clock.now", () => ({ deny: "gone" }));

  on("turn.step", async function*(_$, e) {
    yield { kind: "stop", stopReason: "end_turn", usage: usage1h };

    return { turnId: e.turnId, index: e.index, answer: "ok", toolUses: [], stopReason: "end_turn", usage: usage1h };
  });

  const stream = $.turn.step({ turnId: "t1", index: 0, model: "claude-opus-5-5", effort: "high", messageCount: 1 });

  let r = await stream.next();

  while (!r.done) {
    r = await stream.next();
  }

  expect(r.value).toMatchObject({ answer: "ok" });
});
