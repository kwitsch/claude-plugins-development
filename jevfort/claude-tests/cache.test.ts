import { expect, mock, test } from "claude-code/testing";
import { overridable } from "./behaviors.js";
import { START } from "./constants.js";
import { asRecord } from "./records.js";
import { BAND, BENEATH } from "./ui.js";
import type { Dict } from "./world.js";

const CACHE_TTL = { "5m": 5 * 60_000, "1h": 60 * 60_000 } as const;
const WINDOW_MS = 10 * 60_000;
const EDGE = CACHE_TTL["1h"] - WINDOW_MS;
const COMPACT_MAX_TOKENS = 16_000;

const usage1h = { input_tokens: 5, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 900, cache_creation: { ephemeral_1h_input_tokens: 900 } };

const label = async (ui: { find(q: { type: string; text: RegExp }): Promise<{ children: Array<unknown> } | undefined> }) => (await ui.find({ type: "Text", text: /cache/ }))?.children[0];

const usage5m = { input_tokens: 5, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 900, cache_creation: { ephemeral_5m_input_tokens: 900 } };
const warmRead = { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 900, cache_creation_input_tokens: 0 };
const cold = { input_tokens: 5, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 90_000, model: "claude-opus-5-5" };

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

const readShare = (read: number, input: number) => ({ input_tokens: input, output_tokens: 5, cache_read_input_tokens: read, cache_creation_input_tokens: 0 });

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

const call = (id: string, text: string) => ({ role: "assistant" as const, text: "", toolUses: [{ tool_use_id: id, tool: "Bash", input: { command: "ls" }, text }] });
const result = (id: string, text: string) => ({ role: "user" as const, text: "", toolUses: [], toolResults: [{ tool_use_id: id, text, isError: false }] });
const filler = (role: "user" | "assistant") => ({ role, text: "more", toolUses: [] });

test("the Haiku transcript prints each result once, keeps the tail whole and cuts old tool results", async ($, on) => {
  const asked = haikuSetup(on, "S".repeat(300));

  const messages = [
    { role: "user", text: "go", toolUses: [] },
    call("old", `OLDMARK${"x".repeat(4993)}`),
    result("old", `OLDMARK${"x".repeat(4993)}`),
    filler("assistant"),
    call("new", `NEWMARK${"§".repeat(5000)}`),
    result("new", `NEWMARK${"§".repeat(5000)}`),
    filler("assistant"),
    filler("user"),
    filler("assistant"),
    call("pending", "PENDMARK"),
  ];

  await $.session.compact({ trigger: "manual", messages, instructions: "" });

  expect(asked.length).toBe(1);

  const prompt = asked[0];

  expect(prompt.split("OLDMARK").length).toBe(2);
  expect(prompt).toContain("3000 more chars");
  expect(prompt.split("NEWMARK").length).toBe(2);
  expect((prompt.match(/§/g) ?? []).length).toBe(5000);
  expect(prompt.split("PENDMARK").length).toBe(2);
});

const big = (id: string, c: string) => ({ role: "assistant" as const, text: "", toolUses: [{ tool_use_id: id, tool: "Bash", input: { command: c.repeat(1000) }, text: "" }] });

test("the Haiku transcript clips tool inputs at 400 characters, except in the last 6 messages", async ($, on) => {
  const asked = haikuSetup(on, "S".repeat(300));

  const messages = [
    { role: "user", text: "go", toolUses: [] },
    filler("assistant"),
    filler("user"),
    big("a", "§"),
    big("b", "¶"),
    filler("user"),
    filler("assistant"),
    filler("user"),
    filler("assistant"),
    filler("user"),
  ];

  await $.session.compact({ trigger: "manual", messages, instructions: "" });

  expect((asked[0].match(/§/g)?.length ?? Number.NaN) < 500).toBe(true);
  expect((asked[0].match(/¶/g) ?? []).length).toBe(1000);
});

test("a transcript too long even in the short form gets no Haiku summary", async ($, on) => {
  on("session.compact", () => ({ skip: "test" }));

  const asked = haikuSetup(on, "S".repeat(300));
  const huge = { role: "user" as const, text: "z".repeat(1_300_000), toolUses: [] };

  await $.session.compact({ trigger: "manual", messages: [huge, huge], instructions: "" });

  expect(asked.length).toBe(0);
});

function haikuSetup(on: Parameters<typeof mock.clock>[0], text: string | undefined, outputTokens = 1) {
  mock.store(on, {});

  mock.clock(on);

  on("session.cwd", () => ({ value: "/proj" }));

  on("ui.status", () => ({ value: undefined }));

  on("tool.list", () => ({ value: [] }));

  const asked: Array<string> = [];

  on("model.complete", (_$, e) => {
    asked.push(`${String(e.model)}|${String(e.prompt)}`);

    return { value: text === undefined ? { isAnswered: false, reason: "down" } : { isAnswered: true, text, usage: { input_tokens: 1, output_tokens: outputTokens } } };
  });

  return asked;
}

const SUMMARY = [{ role: "user", text: "summary", toolUses: [] }];

const MESSAGES = [{ role: "user", text: "fix the date bug", toolUses: [] }, { role: "assistant", text: "on it", toolUses: [] }];

test("session.compact is written by Haiku, with the user's note, without jev-api", async ($, on) => {
  const asked = haikuSetup(on, "S".repeat(300));

  const r = asRecord(await $.session.compact({ trigger: "manual", messages: MESSAGES, instructions: "keep the paths" }));

  expect(asked.length).toBe(1);
  expect(asked[0]).toContain("claude-haiku-5-5|");
  expect(asked[0]).toContain("keep the paths");
  expect(asRecord(Array.isArray(r["messages"]) ? r["messages"][0] : undefined)["text"]).toContain("S".repeat(300));
});

test("session.compact falls through to Claude Code when Haiku fails", async ($, on) => {
  haikuSetup(on, undefined);

  let beneath = 0;

  on("session.compact", () => {
    beneath++;

    return { skip: "test" };
  });

  await $.session.compact({ trigger: "auto", messages: MESSAGES });

  expect(beneath).toBe(1);
});

test("a summary that used all of Haiku's tokens was cut off: Claude Code compacts instead", async ($, on) => {
  haikuSetup(on, "S".repeat(300), COMPACT_MAX_TOKENS);

  let beneath = 0;

  on("session.compact", () => {
    beneath++;

    return { skip: "test" };
  });

  const r = asRecord(await $.session.compact({ trigger: "manual", messages: MESSAGES }));

  expect(beneath).toBe(1);
  expect(r["messages"]).toBeUndefined();
});

test("a Haiku summary of 200 characters or fewer falls through to Claude Code", async ($, on) => {
  haikuSetup(on, "S".repeat(150));

  let beneath = 0;

  on("session.compact", () => {
    beneath++;

    return { skip: "test" };
  });

  const r = asRecord(await $.session.compact({ trigger: "manual", messages: MESSAGES }));

  expect(beneath).toBe(1);
  expect(r["messages"]).toBeUndefined();
});

test("a subagent's compaction is left to Claude Code", async ($, on) => {
  const asked = haikuSetup(on, "S".repeat(300));
  let beneath = 0;

  on("session.compact", () => {
    beneath++;

    return { skip: "test" };
  });

  await $.session.compact({ trigger: "auto", agentId: "a1", messages: MESSAGES });

  expect(asked.length).toBe(0);
  expect(beneath).toBe(1);
});

test("a precompute is skipped while Haiku compacts", async ($, on) => {
  const asked = haikuSetup(on, "S".repeat(300));

  const r = asRecord(await $.session.compact({ trigger: "precompute", messages: MESSAGES }));

  expect(r["skip"]).toBeDefined();
  expect(asked.length).toBe(0);
});

test("haikuCompact off leaves the summary to Claude Code", { options: { haikuCompact: false } }, async ($, on) => {
  const asked = haikuSetup(on, "S".repeat(300));

  on("session.compact", () => ({ skip: "test" }));

  await $.session.compact({ trigger: "manual", messages: MESSAGES });

  expect(asked.length).toBe(0);
});

async function respond($: Parameters<Parameters<typeof test>[2]>[0]) {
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
  const state = { compacts: 0, hold: false, held: [] as Array<() => void>, usage: usage1h as Dict };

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
    const answer = { value: { context: { tokens: 1, window: 100, percent } } };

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

  await $.turn.complete({ turnId: "a-t1", agentId: "a1", reason: "answer", answer: "ok", durationMs: 1 });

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

test("a precompute or a vetoed compaction leaves the countdown, a compaction that stands clears it", async ($, on) => {
  const { clock } = chatSetup(on, 70);
  let vetoed = true;

  on("session.compact", () => (vetoed ? { skip: "veto" } : { messages: SUMMARY }));

  on("model.complete", () => ({ value: { isAnswered: false, reason: "down" } }));

  on("ui.render", () => BENEATH);

  await $.session.start(START);

  const ui = await $.ui.mount(BAND);

  await respond($);

  await clock.advance(30_000);

  expect(await label(ui)).toMatch(/^ cache \d+m$/);

  await $.session.compact({ trigger: "precompute", messages: MESSAGES });

  await clock.advance(30_000);

  expect(await label(ui)).toMatch(/^ cache \d+m$/);

  await $.session.compact({ trigger: "manual", messages: MESSAGES });

  await clock.advance(30_000);

  expect(await label(ui)).toMatch(/^ cache \d+m$/);

  vetoed = false;

  await $.session.compact({ trigger: "manual", messages: MESSAGES });

  await clock.advance(30_000);

  expect(await label(ui)).toBeUndefined();

  await ui.unmount();
});

test("a Haiku-written compaction clears the countdown, and the old window does not compact the new chat", async ($, on) => {
  const { clock, state } = chatSetup(on, 70);

  on("model.complete", () => ({ value: { isAnswered: true, text: "S".repeat(300), usage: { input_tokens: 1, output_tokens: 1 } } }));

  on("ui.render", () => BENEATH);

  await $.session.start(START);

  const ui = await $.ui.mount(BAND);

  await respond($);

  await clock.advance(30_000);

  expect(await label(ui)).toMatch(/^ cache \d+m$/);

  const r = asRecord(await $.session.compact({ trigger: "manual", messages: MESSAGES }));

  expect(Array.isArray(r["messages"]) ? r["messages"].length : undefined).toBe(1);

  await clock.advance(30_000);

  expect(await label(ui)).toBeUndefined();

  await clock.advance(CACHE_TTL["1h"]);

  expect(state.compacts).toBe(0);

  await ui.unmount();
});

for (const [path, options, answer] of [["Haiku", {}, "S".repeat(300)], ["Claude Code", { haikuCompact: false }, undefined]] as const) {
  test(`a compaction that stands (${path}) lets the next forced turn end queue /compact again`, { options }, async ($, on) => {
    const { state } = chatSetup(on, 96, () => new Promise(() => {}));

    on("session.compact", () => ({ messages: SUMMARY }));

    on("model.complete", () => ({ value: answer === undefined ? { isAnswered: false, reason: "down" } : { isAnswered: true, text: answer, usage: { input_tokens: 1, output_tokens: 1 } } }));

    await $.session.start(START);

    await respond($);

    expect(state.compacts).toBe(1);

    await respond($);

    expect(state.compacts).toBe(1);

    await $.session.compact({ trigger: "manual", messages: MESSAGES });

    await respond($);

    expect(state.compacts).toBe(2);
  });
}

test("a precompute that Claude Code's own compaction answers leaves the countdown", { options: { haikuCompact: false } }, async ($, on) => {
  const { clock } = chatSetup(on, 70);

  on("session.compact", () => ({ messages: SUMMARY }));

  on("model.complete", () => ({ value: { isAnswered: false, reason: "down" } }));

  on("ui.render", () => BENEATH);

  await $.session.start(START);

  const ui = await $.ui.mount(BAND);

  await respond($);

  await clock.advance(30_000);

  expect(await label(ui)).toMatch(/^ cache \d+m$/);

  await $.session.compact({ trigger: "precompute", messages: MESSAGES });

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
