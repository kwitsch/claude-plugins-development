import type { On, RenderElement, SessionCompactResult } from "claude-code";
import { expect, mock, test } from "claude-code/testing";
import type { MountTarget } from "claude-code/testing";

const HINT: MountTarget<"terminal", "PromptHint"> = { plugin: "smart-compact", component: "PromptHint", props: { isDraft: false, isWorking: false, hint: "? for shortcuts" }, surface: "terminal" };

const hintLine = (on: On) => {
  on("ui.render", { component: "PromptHint" }, (_$, e) => ({ type: "Text", props: {}, children: [`${e.props.hint}${e.props.tail ?? ""}`] }) satisfies RenderElement);
};

const TOOL = "mcp__smart-compact__compact";

type Fx = { percent?: number; ttl?: "5m" | "1h"; expiresAt?: number; autoCompact?: boolean; background?: boolean; skip?: boolean; lockAutoCompact?: boolean };

// WARNING: the kit answers a `$.session.compact` call from a `{ value }`, though the hook type says SessionCompactResult.
const compacted = (value: SessionCompactResult) => Object.assign({ messages: [] }, { value });

function setup(on: On, fx: Fx = {}) {
  const state = { percent: fx.percent ?? 0, compacts: [] as Array<string | undefined>, prompts: [] as Array<string>, toasts: [] as Array<string>, registered: [] as Array<unknown>, sets: [] as Array<unknown>, expiresAt: fx.expiresAt, reads: 0 };
  const clock = mock.clock(on);

  on("tool.register", (_$, e) => {
    state.registered.push(e.name);

    return { value: { tool: TOOL } };
  });

  on("config.set", (_$, e) => {
    state.sets.push(e.value);

    return fx.lockAutoCompact === true ? { deny: "managed by policy" } : { value: e.value };
  });

  on("config.list", () => ({ value: [{ key: "autoCompact", label: "Auto-compact", kind: "boolean" as const, value: fx.autoCompact ?? false, provider: { plugin: "engine", tier: "core" as const }, isLocked: false as const }] }));

  on("session.usage", () => {
    state.reads++;

    return { value: { startedAt: 0, context: { window: 100, percent: state.percent }, rateLimits: [], promptCache: state.expiresAt === undefined ? undefined : { isWarm: true, expiresAt: state.expiresAt, ttl: fx.ttl ?? "1h" } } };
  });

  on("session.start", async (_$, e) => ({ cwd: e.cwd }));

  on("session.end", (_$, e) => ({ sessionId: String(e.sessionId) }));

  on("turn.start", (_$, e) => ({ turnId: e.turnId }));

  on("turn.complete", () => ({ text: "" }));

  on("session.waitUntil", () => ({ value: undefined }));

  on("ui.log", () => ({ value: undefined }));

  on("session.measure", (_$, e) => ({ changed: e.changed }));

  on("agent.list", () => ({ value: (fx.background ? ["a1"] : []).map((id) => ({ id, description: "d", type: "general-purpose", status: "running" as const, kind: "local_agent" as const, taskStatus: "running" as const, label: "d", startTime: 0, cwd: "/p", tokenCount: 0, tokenSamples: [], hasRow: false, concurrent: 1, depth: 1 })) }));

  on("session.compact", (_$, e) => {
    state.compacts.push(e.instructions);

    return fx.skip === true ? compacted({ skip: "off" }) : compacted({ messages: [] });
  });

  on("prompt.submit", (_$, e) => {
    state.prompts.push(String(e.text));

    return { text: String(e.text) };
  });

  on("ui.toast", (_$, e) => {
    state.toasts.push(String(e.text));

    return { value: undefined };
  });

  return { state, clock };
}

const row = (value: boolean) => ({ key: "autoCompact", value, previous: !value, provider: { plugin: "engine", tier: "core" as const }, origin: { kind: "composer" as const } });

const END = { turnId: "t", reason: "answer", answer: "Done.", durationMs: 1, isAborted: false } as const;

test("a turn end below every limit compacts nothing", async ($, on) => {
  const { state, clock } = setup(on, { percent: 30 });

  await $.session.start({ cwd: "/p", surface: "terminal", isInteractive: true });

  await $.turn.complete(END);

  await clock.settle();

  expect(state.compacts).toEqual([]);
});

test("the weak limit compacts at a turn end without background work", async ($, on) => {
  const { state, clock } = setup(on, { percent: 60 });

  await $.session.start({ cwd: "/p", surface: "terminal", isInteractive: true });

  await $.turn.complete(END);

  await clock.settle();

  expect(state.compacts).toEqual([undefined]);
});

test("the weak limit waits while a background agent runs, the hard limit does not", async ($, on) => {
  const { state, clock } = setup(on, { percent: 70, background: true });

  await $.session.start({ cwd: "/p", surface: "terminal", isInteractive: true });

  await $.session.append({ origin: { kind: "tool", tool: "Agent" }, door: "tool-result", uuid: "row-1", message: { type: "user", role: "user", content: [{ type: "tool_result", tool_use_id: "x", content: "Async agent launched successfully\nagentId: a1" }] } });

  await $.turn.complete(END);

  await clock.settle();

  expect(state.compacts).toEqual([]);

  state.percent = 95;

  await $.turn.complete(END);

  await clock.settle();

  expect(state.compacts).toEqual([undefined]);
});

test("a turn that did not end in an answer is not compacted", async ($, on) => {
  const { state, clock } = setup(on, { percent: 99 });

  await $.session.start({ cwd: "/p", surface: "terminal", isInteractive: true });

  await $.turn.complete({ ...END, reason: "error", answer: "" });

  await clock.settle();

  expect(state.compacts).toEqual([]);
});

test("the compact tool queues a compaction for the turn end, then continues the conversation", async ($, on) => {
  const { state, clock } = setup(on, { percent: 5 });

  await $.session.start({ cwd: "/p", surface: "terminal", isInteractive: true });

  const r = await $.tool.call({ tool: TOOL, instructions: "keep the plan" });

  expect(r.result).toBe("smart-compact: compaction queued. End your turn now with one short line; the conversation is compacted once the turn ends and then continues.");
  expect(state.compacts).toEqual([]);

  await $.turn.complete(END);

  await clock.settle();

  expect(state.compacts).toEqual(["keep the plan"]);
  expect(state.prompts).toEqual(["smart-compact: the requested compaction is over. Continue with the task where you left off."]);
});

test("the compact tool refuses a non-string instructions input", async ($, on) => {
  setup(on);

  await $.session.start({ cwd: "/p", surface: "terminal", isInteractive: true });

  expect(await $.tool.call({ tool: TOOL, instructions: 5 })).toEqual({ deny: "compact: instructions must be a string" });
});

test("the tool is registered at session start", async ($, on) => {
  const { state } = setup(on);

  await $.session.start({ cwd: "/p", surface: "terminal", isInteractive: true });

  expect(state.registered).toEqual(["compact"]);
});

test("a session start switches the built-in auto-compact off without a toast", async ($, on) => {
  const { state } = setup(on, { autoCompact: true });

  await $.session.start({ cwd: "/p", surface: "terminal", isInteractive: true });

  expect(state.sets).toEqual([false]);
  expect(state.toasts).toEqual([]);
});

test("a session start whose auto-compact row is locked falls back to the toast", async ($, on) => {
  const { state } = setup(on, { autoCompact: true, lockAutoCompact: true });

  await $.session.start({ cwd: "/p", surface: "terminal", isInteractive: true });

  expect(state.toasts).toEqual(["smart-compact: built-in auto-compact is on and could not be switched off. It can compact at a bad moment: turn it off in /config."]);
});

test("a session start with auto-compact off sets nothing and toasts nothing", async ($, on) => {
  const { state } = setup(on, { autoCompact: false });

  await $.session.start({ cwd: "/p", surface: "terminal", isInteractive: true });

  expect(state.sets).toEqual([]);
  expect(state.toasts).toEqual([]);
});

test("turning auto-compact on in /config is answered with off", async ($, on) => {
  const { state } = setup(on);

  await $.session.start({ cwd: "/p", surface: "terminal", isInteractive: true });

  const r = await $.config.set(row(true));

  expect(r.value).toBe(false);
  expect(state.sets).toEqual([false]);
  expect(state.toasts).toEqual([]);
});

test("turning auto-compact off in /config passes through", async ($, on) => {
  const { state } = setup(on);

  await $.session.start({ cwd: "/p", surface: "terminal", isInteractive: true });

  await $.config.set(row(false));

  expect(state.sets).toEqual([false]);
});

test("a 1-hour cache compacts once 10 minutes are left and the context is 20 % full", async ($, on) => {
  const { state, clock } = setup(on, { percent: 25, ttl: "1h", expiresAt: 3_600_000 });

  await $.session.start({ cwd: "/p", surface: "terminal", isInteractive: true });

  await $.session.measure({ context: { window: 100, percent: 25 }, rateLimits: [], promptCache: { isWarm: true, expiresAt: 3_600_000, ttl: "1h" }, changed: ["promptCache"] });

  await clock.advance(49 * 60_000);

  expect(state.compacts).toEqual([]);

  await clock.advance(2 * 60_000);

  expect(state.compacts).toEqual([undefined]);
});

test("a 1-hour cache below the fill limit is left alone", async ($, on) => {
  const { state, clock } = setup(on, { percent: 10, ttl: "1h", expiresAt: 3_600_000 });

  await $.session.start({ cwd: "/p", surface: "terminal", isInteractive: true });

  await $.session.measure({ context: { window: 100, percent: 10 }, rateLimits: [], promptCache: { isWarm: true, expiresAt: 3_600_000, ttl: "1h" }, changed: ["promptCache"] });

  await clock.advance(55 * 60_000);

  expect(state.compacts).toEqual([]);
});

test("a 5-minute cache gets no cache part in the tail and no cold-cache compaction", async ($, on) => {
  const { state, clock } = setup(on, { percent: 90, ttl: "5m", expiresAt: 300_000 });

  hintLine(on);

  await $.session.start({ cwd: "/p", surface: "terminal", isInteractive: true });

  const ui = await $.ui.mount(HINT);

  await $.session.measure({ context: { window: 100, percent: 90 }, rateLimits: [], promptCache: { isWarm: true, expiresAt: 300_000, ttl: "5m" }, changed: ["promptCache"] });

  await clock.advance(6 * 60_000);

  expect(state.compacts).toEqual([]);

  expect(await line(ui)).toBe("? for shortcuts  context 90%");

  await ui.unmount();
});

test("a running turn holds the cold-cache compaction back", async ($, on) => {
  const { state, clock } = setup(on, { percent: 25, ttl: "1h", expiresAt: 3_600_000 });

  await $.session.start({ cwd: "/p", surface: "terminal", isInteractive: true });

  await $.session.measure({ context: { window: 100, percent: 25 }, rateLimits: [], promptCache: { isWarm: true, expiresAt: 3_600_000, ttl: "1h" }, changed: ["promptCache"] });

  await $.turn.start({ turnId: "t", text: "go" });

  await clock.advance(55 * 60_000);

  expect(state.compacts).toEqual([]);
});

test("the cold-cache timer is armed again when a turn ends", async ($, on) => {
  const { state, clock } = setup(on, { percent: 25, ttl: "1h", expiresAt: 3_600_000 });

  await $.session.start({ cwd: "/p", surface: "terminal", isInteractive: true });

  await $.turn.start({ turnId: "t", text: "go" });

  await $.session.measure({ context: { window: 100, percent: 25 }, rateLimits: [], promptCache: { isWarm: true, expiresAt: 3_600_000, ttl: "1h" }, changed: ["promptCache"] });

  await $.turn.complete({ ...END, answer: "ok" });

  await clock.settle();

  expect(state.compacts).toEqual([]);

  await clock.advance(51 * 60_000);

  expect(state.compacts).toEqual([undefined]);
});

test("an idle chat below the fill limit does not poll every second", async ($, on) => {
  const { state, clock } = setup(on, { percent: 10, ttl: "1h", expiresAt: 3_600_000 });

  await $.session.start({ cwd: "/p", surface: "terminal", isInteractive: true });

  await $.session.measure({ context: { window: 100, percent: 10 }, rateLimits: [], promptCache: { isWarm: true, expiresAt: 3_600_000, ttl: "1h" }, changed: ["promptCache"] });

  await clock.advance(55 * 60_000);

  expect(state.reads).toBeLessThan(5);
});

test("a requested compaction that is skipped still continues the conversation", async ($, on) => {
  const { state, clock } = setup(on, { skip: true });

  await $.session.start({ cwd: "/p", surface: "terminal", isInteractive: true });

  await $.tool.call({ tool: TOOL });

  await $.turn.complete(END);

  await clock.settle();

  expect(state.prompts).toEqual(["smart-compact: the requested compaction is over. Continue with the task where you left off."]);
});

test("an aborted turn drops a requested compaction and sends no continue prompt", async ($, on) => {
  const { state, clock } = setup(on);

  await $.session.start({ cwd: "/p", surface: "terminal", isInteractive: true });

  await $.tool.call({ tool: TOOL });

  await $.turn.complete({ ...END, reason: "aborted", answer: "", isAborted: true });

  await clock.settle();

  await $.turn.complete(END);

  await clock.settle();

  expect(state.compacts).toEqual([]);
  expect(state.prompts).toEqual([]);
});

test("two compact calls in one turn join their instructions", async ($, on) => {
  const { state, clock } = setup(on);

  await $.session.start({ cwd: "/p", surface: "terminal", isInteractive: true });

  await $.tool.call({ tool: TOOL, instructions: "keep the plan" });

  await $.tool.call({ tool: TOOL, instructions: "keep the diff" });

  await $.turn.complete(END);

  await clock.settle();

  expect(state.compacts).toEqual(["keep the plan\nkeep the diff"]);
});

test("a fill of exactly 100 % compacts at the hard limit", async ($, on) => {
  const { state, clock } = setup(on, { percent: 100 });

  await $.session.start({ cwd: "/p", surface: "terminal", isInteractive: true });

  await $.turn.complete(END);

  await clock.settle();

  expect(state.compacts).toEqual([undefined]);
});

const MEASURE = (expiresAt: number, ttl: "5m" | "1h" = "1h") => ({ context: { window: 100, percent: 25 }, rateLimits: [], promptCache: { isWarm: true, expiresAt, ttl }, changed: ["promptCache" as const] });

const find = async (ui: { find(q: { type: string; text: RegExp }): Promise<{ children: Array<unknown> } | undefined> }) => ui.find({ type: "Text", text: /context|compacted|cache/ });

const line = async (ui: { find(q: { type: string; text: RegExp }): Promise<{ children: Array<unknown> } | undefined> }) => (await find(ui))?.children[0];

test("the hint line shows context 0% from session start and then gets the context fill and the cache countdown as its tail", async ($, on) => {
  const { clock } = setup(on, { percent: 5, expiresAt: 3_600_000 });

  hintLine(on);

  await $.session.start({ cwd: "/p", surface: "terminal", isInteractive: true });

  const ui = await $.ui.mount(HINT);

  await clock.settle();

  expect(await line(ui)).toBe("? for shortcuts  context 0%");

  await $.session.measure(MEASURE(3_600_000));

  await clock.settle();

  expect(await line(ui)).toBe("? for shortcuts  context 25% · cache 60m");

  await ui.unmount();
});

test("the tail's minutes move with the ticker and read cache cold once the cache lapsed", async ($, on) => {
  const { clock } = setup(on, { percent: 5, expiresAt: 3_600_000 });

  hintLine(on);

  await $.session.start({ cwd: "/p", surface: "terminal", isInteractive: true });

  const ui = await $.ui.mount(HINT);

  await $.session.measure(MEASURE(3_600_000));

  await clock.settle();

  expect(await line(ui)).toBe("? for shortcuts  context 25% · cache 60m");

  await clock.advance(41 * 60_000);

  expect(await line(ui)).toBe("? for shortcuts  context 25% · cache 19m");

  await clock.advance(18 * 60_000 + 30_000);

  expect(await line(ui)).toBe("? for shortcuts  context 25% · cache 0m");

  await clock.advance(90_000);

  expect(await line(ui)).toBe("? for shortcuts  context 25% · cache cold");

  await ui.unmount();
});

test("after the cold-cache compaction the tail says compacted instead of the time", async ($, on) => {
  const { state, clock } = setup(on, { percent: 25, expiresAt: 3_600_000 });

  hintLine(on);

  await $.session.start({ cwd: "/p", surface: "terminal", isInteractive: true });

  const ui = await $.ui.mount(HINT);

  await $.session.measure(MEASURE(3_600_000));

  await clock.advance(51 * 60_000);

  expect(state.compacts).toEqual([undefined]);

  expect(await line(ui)).toBe("? for shortcuts  context 0% · compacted");

  await $.session.measure(MEASURE(7_200_000));

  await clock.settle();

  expect(await line(ui)).toMatch(/ · cache \d+m$/);

  await ui.unmount();
});

test("any completed compaction replaces the cache part with compacted until the next cache measure", async ($, on) => {
  const { state, clock } = setup(on, { percent: 100, expiresAt: 3_600_000 });

  hintLine(on);

  await $.session.start({ cwd: "/p", surface: "terminal", isInteractive: true });

  const ui = await $.ui.mount(HINT);

  await $.session.measure(MEASURE(3_600_000));

  await $.turn.complete(END);

  await clock.settle();

  expect(state.compacts).toEqual([undefined]);

  expect(await line(ui)).toBe("? for shortcuts  context 0% · compacted");

  await $.session.measure(MEASURE(7_200_000));

  await clock.settle();

  expect(await line(ui)).toMatch(/^\? for shortcuts {2}context 25% \u00b7 cache \d+m$/);

  await ui.unmount();
});

test("a session end removes the tail", async ($, on) => {
  const { clock } = setup(on, { percent: 5, expiresAt: 3_600_000 });

  hintLine(on);

  await $.session.start({ cwd: "/p", surface: "terminal", isInteractive: true });

  const ui = await $.ui.mount(HINT);

  await $.session.measure(MEASURE(3_600_000));

  await clock.settle();

  expect(await line(ui)).toBe("? for shortcuts  context 25% · cache 60m");

  await $.session.end({ reason: "logout", sessionId: "s1", resume: { id: "s1" } });

  await clock.settle();

  expect(await find(ui)).toBeUndefined();

  expect(await ui.find({ type: "Text", text: "? for shortcuts" })).toBeDefined();

  await ui.unmount();
});

test("a clear keeps the context figure and the ticker running", async ($, on) => {
  const { clock } = setup(on, { percent: 5, expiresAt: 3_600_000 });

  hintLine(on);

  await $.session.start({ cwd: "/p", surface: "terminal", isInteractive: true });

  const ui = await $.ui.mount(HINT);

  await $.session.measure(MEASURE(3_600_000));

  await clock.settle();

  await $.session.end({ reason: "clear", sessionId: "s1", resume: { id: "s1" } });

  await clock.settle();

  expect(await line(ui)).toBe("? for shortcuts  context 0%");

  await ui.unmount();
});

test("the fill comes from tokens and window when the engine sends no percent", async ($, on) => {
  const { clock } = setup(on, { percent: 5, expiresAt: 3_600_000 });

  hintLine(on);

  await $.session.start({ cwd: "/p", surface: "terminal", isInteractive: true });

  const ui = await $.ui.mount(HINT);

  await $.session.measure({ context: { window: 100, tokens: 40 }, rateLimits: [], promptCache: { isWarm: true, expiresAt: 3_600_000, ttl: "1h" }, changed: ["context", "promptCache"] });

  await clock.settle();

  expect(await line(ui)).toBe("? for shortcuts  context 40% · cache 60m");

  await ui.unmount();
});

test("a context-only measure updates the tail's fill without a cache change", async ($, on) => {
  const { clock } = setup(on, { percent: 5, expiresAt: 3_600_000 });

  hintLine(on);

  await $.session.start({ cwd: "/p", surface: "terminal", isInteractive: true });

  const ui = await $.ui.mount(HINT);

  await $.session.measure(MEASURE(3_600_000));

  await clock.settle();

  expect(await line(ui)).toBe("? for shortcuts  context 25% · cache 60m");

  // WARNING: do not advance the clock here; the 15 s ticker would redraw and hide a missing context refresh.
  await $.session.measure({ context: { window: 100, percent: 40 }, rateLimits: [], promptCache: { isWarm: true, expiresAt: 3_600_000, ttl: "1h" }, changed: ["context"] });

  await clock.settle();

  expect(await line(ui)).toBe("? for shortcuts  context 40% · cache 60m");

  await ui.unmount();
});
