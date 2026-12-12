import { expect, mock, test } from "claude-code/testing";
import { overridable } from "../../../test/support/behaviors.ts";
import { START } from "../../../test/support/constants.ts";
import type { Usage } from "../../../test/support/engine.ts";
import type { Runner } from "../../../test/support/types.ts";
import { BAND, BENEATH } from "../../../test/support/ui.ts";
import { CACHE_TTL } from "./cache.ts";

const usage1h: Usage = { model: "claude-opus-5-5", input_tokens: 5, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 900, cache_creation: { ephemeral_1h_input_tokens: 900 } };

const label = async (ui: { find(q: { type: string; text: RegExp }): Promise<{ children: Array<unknown> } | undefined> }) => (await ui.find({ type: "Text", text: /cache/ }))?.children[0];

const usage5m: Usage = { model: "claude-opus-5-5", input_tokens: 5, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 900, cache_creation: { ephemeral_5m_input_tokens: 900 } };
const warmRead: Usage = { model: "claude-opus-5-5", input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 900, cache_creation_input_tokens: 0 };
const cold: Usage = { input_tokens: 5, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 90_000, model: "claude-opus-5-5" };

test("a 1-hour cache write starts a 59-minute countdown", async ($, on) => {
  on("ui.render", () => BENEATH);

  const { clock } = chatSetup(on);

  await $.session.start(START);

  const ui = await $.ui.mount(BAND);

  await respond($);

  await clock.settle();

  expect(await label(ui)).toBe(" cache 59m");

  await ui.unmount();
});

test("a 5-minute cache write starts a countdown of about 5 minutes", async ($, on) => {
  on("ui.render", () => BENEATH);

  const { clock, state } = chatSetup(on);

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

  const { clock, state } = chatSetup(on);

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

  const { clock, state } = chatSetup(on);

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

    const { clock, state } = chatSetup(on);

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

    const { clock, state } = chatSetup(on);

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

  const { clock } = chatSetup(on);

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

  const { clock, state } = chatSetup(on);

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

function chatSetup(testOn: Parameters<typeof mock.clock>[0], wrapMocks = false) {
  const { on, mockOn, over } = overridable(testOn, wrapMocks);

  mock.store(mockOn, {});

  const clock = mock.clock(mockOn);
  const state = { usage: usage1h };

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

  return { clock, state, over };
}

test("a repeated session.start (reload) replaces the cache tick instead of adding a second one", async ($, on) => {
  let reads = 0;
  const { clock, over } = chatSetup(on, true);

  over("clock.now", (_$, e, next) => {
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
    const { clock, over } = chatSetup(on, true);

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

test("a subagent's response leaves the main loop's cache countdown alone", async ($, on) => {
  const { clock } = chatSetup(on);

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

test("the countdown sits above another plugin's band while the effort row is hidden", { options: { routing: false } }, async ($, on) => {
  const { clock } = chatSetup(on);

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
  const { clock } = chatSetup(on);

  on("ui.render", () => BENEATH);

  await $.session.start(START);

  const ui = await $.ui.mount(BAND);

  await respond($);

  await clock.settle();

  expect(await label(ui)).toBe(" cache 59m");

  await $.session.end({ reason: "clear", sessionId: "s1", resume: { id: "s1" } });

  await clock.settle();

  expect(await label(ui)).toBeUndefined();

  await ui.unmount();
});

test("a session.start (reload) after a response starts the countdown over", async ($, on) => {
  const { clock } = chatSetup(on);

  on("ui.render", () => BENEATH);

  await $.session.start(START);

  const ui = await $.ui.mount(BAND);

  await respond($);

  await clock.settle();

  expect(await label(ui)).toBe(" cache 59m");

  await $.session.start(START);

  await clock.settle();

  expect(await label(ui)).toBeUndefined();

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
