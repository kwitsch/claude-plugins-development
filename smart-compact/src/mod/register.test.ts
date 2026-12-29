import type { On, SessionCompactResult } from "claude-code";
import { expect, mock, test } from "claude-code/testing";
import type { Engine } from "claude-code/testing";
import { WIDGET_TOOL } from "./widget.ts";

const TOOL = "mcp__smart-compact__compact";

type Fx = { widgetDenials?: number; percent?: number; ttl?: "5m" | "1h"; expiresAt?: number; autoCompact?: boolean; skip?: boolean; dropPrompt?: string; holdCommand?: boolean; failCommand?: boolean; lockAutoCompact?: boolean };

// WARNING: the kit answers a `$.session.compact` call from a `{ value }`, though the hook type says SessionCompactResult.
const compacted = (value: SessionCompactResult) => Object.assign({ messages: [] }, { value });

function setup(on: On, fx: Fx = {}) {
  let releaseCommand = () => {};

  const gate = new Promise<void>((resolve) => {
    releaseCommand = resolve;
  });

  const state = { percent: fx.percent ?? 0, compacts: [] as Array<string | undefined>, prompts: [] as Array<string>, toasts: [] as Array<string>, registered: [] as Array<unknown>, logs: [] as Array<string>, widgets: [] as Array<{ id: unknown; category: unknown; kind: unknown; text: unknown }>, widgetDenials: fx.widgetDenials ?? 0, sets: [] as Array<unknown>, expiresAt: fx.expiresAt, reads: 0, requests: 0, order: [] as Array<string>, releaseCommand: () => releaseCommand() };
  const clock = mock.clock(on);

  on("tool.register", (_$, e) => {
    state.registered.push(e.name);

    return { value: { tool: TOOL } };
  });

  on("tool.call", (_$, e) => {
    if (e.tool !== WIDGET_TOOL) {
      return { result: "tool output" };
    }

    state.widgets.push({ id: e["id"], category: e["category"], kind: e["kind"], text: e["text"] });

    return state.widgets.length <= state.widgetDenials ? { deny: "widget-space is not registered yet" } : { result: "ok" };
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

  on("turn.step", async function*(_$, e) {
    state.requests++;

    yield { kind: "text", index: 0, text: "from claude" };

    yield { kind: "stop", stopReason: "end_turn", usage: null };

    return { turnId: e.turnId, index: e.index, answer: "from claude", toolUses: [], stopReason: "end_turn", usage: null };
  });

  on("turn.complete", () => ({ text: "" }));

  on("session.waitUntil", () => ({ value: undefined }));

  on("ui.log", (_$, e) => (state.logs.push(String(e.text)), { value: undefined }));

  on("session.measure", (_$, e) => ({ changed: e.changed }));

  on("session.compact", (_$, e) => {
    state.compacts.push(e.instructions);

    return fx.skip === true ? compacted({ skip: "off" }) : compacted({ messages: [] });
  });

  on("command.run", async (_$, e) => {
    state.order.push(`/${e.command} ${e.args}`.trim());

    if (fx.failCommand === true) {
      throw new Error("no command here");
    }

    if (fx.holdCommand === true) {
      await gate;
    }

    return {};
  });

  on("prompt.submit", (_$, e) => {
    state.prompts.push(String(e.text));

    state.order.push(String(e.text));

    if (fx.dropPrompt !== undefined) {
      return { drop: fx.dropPrompt };
    }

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

test("the weak limit compacts at a turn end while a background agent still runs", async ($, on) => {
  const { state, clock } = setup(on, { percent: 70 });

  await $.session.start({ cwd: "/p", surface: "terminal", isInteractive: true });

  await $.session.append({ origin: { kind: "tool", tool: "Agent" }, door: "tool-result", uuid: "row-1", message: { type: "user", role: "user", content: [{ type: "tool_result", tool_use_id: "x", content: "Async agent launched successfully\nagentId: a1" }] } });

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
  expect(state.prompts).toEqual(["smart-compact: the compaction is over. If the user's latest message is not answered yet, answer it first; otherwise continue with the task where you left off."]);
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

test("a 5-minute cache reads ♻️ empty and gets no cold-cache compaction", async ($, on) => {
  const { state, clock } = setup(on, { percent: 90, ttl: "5m", expiresAt: 300_000 });

  await $.session.start({ cwd: "/p", surface: "terminal", isInteractive: true });

  await $.session.measure({ context: { window: 100, percent: 90 }, rateLimits: [], promptCache: { isWarm: true, expiresAt: 300_000, ttl: "5m" }, changed: ["promptCache"] });

  await clock.advance(6 * 60_000);

  expect(state.compacts).toEqual([]);

  expect(texts(state)).toEqual(["♻️ empty"]);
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

  expect(state.prompts).toEqual(["smart-compact: the compaction is over. If the user's latest message is not answered yet, answer it first; otherwise continue with the task where you left off."]);
});

test("a dropped continue prompt is logged and toasted", async ($, on) => {
  const { state, clock } = setup(on, { dropPrompt: "refused" });

  await $.session.start({ cwd: "/p", surface: "terminal", isInteractive: true });

  await $.tool.call({ tool: TOOL });

  await $.turn.complete(END);

  await clock.settle();

  expect(state.logs).toContain("the follow-up prompt failed: refused");
  expect(state.toasts).toEqual(["smart-compact: the conversation could not be continued by itself. Ask Claude to continue the task."]);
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

const texts = (state: { widgets: Array<{ text: unknown }> }) => state.widgets.map((w) => w.text);

const last = (state: { widgets: Array<{ text: unknown }> }) => state.widgets.at(-1)?.text;

test("session start sends the infobar widget as ♻️ empty, the cache measure then ♻️ hot; unchanged text is not sent again", async ($, on) => {
  const { state, clock } = setup(on, { percent: 5, expiresAt: 3_600_000 });

  await $.session.start({ cwd: "/p", surface: "terminal", isInteractive: true });

  await clock.settle();

  expect(state.widgets).toEqual([{ id: "cache", category: "infobar", kind: "infotext", text: "♻️ empty" }]);

  await $.session.measure(MEASURE(3_600_000));

  await clock.settle();

  expect(texts(state)).toEqual(["♻️ empty", "♻️ hot"]);

  await $.session.measure(MEASURE(3_600_000));

  expect(texts(state)).toEqual(["♻️ empty", "♻️ hot"]);
});

test("the widget moves with the ticker from ♻️ hot to the minutes and reads ♻️ cold once the cache lapsed", async ($, on) => {
  const { state, clock } = setup(on, { percent: 5, expiresAt: 3_600_000 });

  await $.session.start({ cwd: "/p", surface: "terminal", isInteractive: true });

  await $.session.measure(MEASURE(3_600_000));

  await clock.settle();

  expect(last(state)).toBe("♻️ hot");

  await clock.advance(41 * 60_000);

  expect(last(state)).toBe("♻️ 19m");

  await clock.advance(18 * 60_000 + 30_000);

  expect(last(state)).toBe("♻️ 0m");

  await clock.advance(90_000);

  expect(last(state)).toBe("♻️ cold");
});

test("after the cold-cache compaction the widget says compacted instead of the time", async ($, on) => {
  const { state, clock } = setup(on, { percent: 25, expiresAt: 3_600_000 });

  await $.session.start({ cwd: "/p", surface: "terminal", isInteractive: true });

  await $.session.measure(MEASURE(3_600_000));

  await clock.advance(51 * 60_000);

  expect(state.compacts).toEqual([undefined]);

  expect(last(state)).toBe("compacted");

  await $.session.measure(MEASURE(7_200_000));

  await clock.settle();

  expect(last(state)).toBe("♻️ hot");
});

test("any completed compaction replaces the cache part with compacted until the next cache measure", async ($, on) => {
  const { state, clock } = setup(on, { percent: 100, expiresAt: 3_600_000 });

  await $.session.start({ cwd: "/p", surface: "terminal", isInteractive: true });

  await $.session.measure(MEASURE(3_600_000));

  await $.turn.complete(END);

  await clock.settle();

  expect(state.compacts).toEqual([undefined]);

  expect(last(state)).toBe("compacted");

  await $.session.measure(MEASURE(7_200_000));

  await clock.settle();

  expect(last(state)).toBe("♻️ hot");
});

test("a session end that is no clear sends no widget call (at shutdown the tool call is unavailable)", async ($, on) => {
  const { state, clock } = setup(on, { percent: 5, expiresAt: 3_600_000 });

  await $.session.start({ cwd: "/p", surface: "terminal", isInteractive: true });

  await $.session.measure(MEASURE(3_600_000));

  await clock.settle();

  expect(last(state)).toBe("♻️ hot");

  const before = state.widgets.length;

  await $.session.end({ reason: "logout", sessionId: "s1", resume: { id: "s1" } });

  await clock.settle();

  expect(state.widgets.length).toBe(before);
});

test("a clear sets the widget back to ♻️ empty and keeps the ticker running", async ($, on) => {
  const { state, clock } = setup(on, { percent: 5, expiresAt: 3_600_000 });

  await $.session.start({ cwd: "/p", surface: "terminal", isInteractive: true });

  await $.session.measure(MEASURE(3_600_000));

  await clock.settle();

  await $.session.end({ reason: "clear", sessionId: "s1", resume: { id: "s1" } });

  await clock.settle();

  expect(last(state)).toBe("♻️ empty");

  const before = state.reads;

  await clock.advance(30_000);

  expect(state.reads).toBe(before);
});

test("a refused widget call is retried at the next refresh and logged once", async ($, on) => {
  const { state, clock } = setup(on, { percent: 5, expiresAt: 3_600_000, widgetDenials: 2 });

  await $.session.start({ cwd: "/p", surface: "terminal", isInteractive: true });

  await $.session.measure(MEASURE(3_600_000));

  await clock.advance(30_000);

  expect(texts(state)).toEqual(["♻️ empty", "♻️ hot", "♻️ hot"]);

  expect(state.logs.filter((l) => l.includes("sending the cache widget failed"))).toEqual(["sending the cache widget failed, retrying at the next refresh: widget-space is not registered yet"]);
});

const HARD_STOP = "smart-compact: the context limit is reached. The conversation is compacted now and then continues.";

const CONTINUE = "smart-compact: the compaction is over. If the user's latest message is not answered yet, answer it first; otherwise continue with the task where you left off.";

const STOP_CHUNKS = [{ kind: "text", index: 0, text: HARD_STOP }, { kind: "stop", stopReason: "end_turn", usage: null }];

const CLAUDE_CHUNKS = [{ kind: "text", index: 0, text: "from claude" }, { kind: "stop", stopReason: "end_turn", usage: null }];

const runStep = async ($: Engine, index: number, extra: { agentId?: string } = {}) => {
  const chunks: Array<unknown> = [];

  for await (const chunk of $.turn.step({ turnId: "t", index, model: "m", messageCount: 1, ...extra })) {
    chunks.push(chunk);
  }

  return chunks;
};

test("at the hard limit a main step is answered without a request; the turn end compacts once and continues", async ($, on) => {
  const { state, clock } = setup(on, { percent: 95 });

  await $.session.start({ cwd: "/p", surface: "terminal", isInteractive: true });

  expect(await runStep($, 3)).toEqual(STOP_CHUNKS);

  await clock.settle();

  expect(state.requests).toBe(0);
  expect(state.compacts).toEqual([]);

  await $.turn.complete(END);

  await clock.settle();

  expect(state.compacts).toEqual([undefined]);
  expect(state.prompts).toEqual([CONTINUE]);
});

test("the first step of a turn is checked too", async ($, on) => {
  const { state } = setup(on, { percent: 95 });

  await $.session.start({ cwd: "/p", surface: "terminal", isInteractive: true });

  expect(await runStep($, 0)).toEqual(STOP_CHUNKS);

  expect(state.requests).toBe(0);
});

test("below the hard limit a main step reaches the model", async ($, on) => {
  const { state } = setup(on, { percent: 94 });

  await $.session.start({ cwd: "/p", surface: "terminal", isInteractive: true });

  expect(await runStep($, 1)).toEqual(CLAUDE_CHUNKS);

  expect(state.requests).toBe(1);
});

test("hard_limit 0 never stops a turn", { options: { hard_limit: 0 } }, async ($, on) => {
  const { state } = setup(on, { percent: 100 });

  await $.session.start({ cwd: "/p", surface: "terminal", isInteractive: true });

  expect(await runStep($, 1)).toEqual(CLAUDE_CHUNKS);

  expect(state.requests).toBe(1);
});

test("a subagent's step is not stopped at the hard limit", async ($, on) => {
  const { state } = setup(on, { percent: 95 });

  await $.session.start({ cwd: "/p", surface: "terminal", isInteractive: true });

  expect(await runStep($, 1, { agentId: "a1" })).toEqual(CLAUDE_CHUNKS);

  expect(state.requests).toBe(1);
});

test("a headless run is stopped at the hard limit, compacts with /compact and continues only afterwards", async ($, on) => {
  const { state, clock } = setup(on, { percent: 95 });

  await $.session.start({ cwd: "/p", surface: null, isInteractive: false });

  expect(await runStep($, 1)).toEqual(STOP_CHUNKS);

  await $.turn.complete(END);

  await clock.settle();

  expect(state.requests).toBe(0);
  expect(state.compacts).toEqual([]);
  expect(state.order).toEqual(["/compact", CONTINUE]);
});

test("a headless run hands the compact tool's instructions to /compact", async ($, on) => {
  const { state, clock } = setup(on, { percent: 5 });

  await $.session.start({ cwd: "/p", surface: null, isInteractive: false });

  await $.tool.call({ tool: TOOL, instructions: "keep the plan" });

  await $.turn.complete(END);

  await clock.settle();

  expect(state.order).toEqual(["/compact keep the plan", CONTINUE]);
});

test("a headless run never compacts behind an answer; the next turn catches up on the weak limit", async ($, on) => {
  const { state, clock } = setup(on, { percent: 70 });

  await $.session.start({ cwd: "/p", surface: null, isInteractive: false });

  expect(await runStep($, 1)).toEqual(CLAUDE_CHUNKS);

  await $.turn.complete(END);

  await clock.settle();

  expect(state.order).toEqual([]);

  expect(await runStep($, 0)).toEqual(STOP_CHUNKS);

  await $.turn.complete(END);

  await clock.settle();

  expect(state.order).toEqual(["/compact", CONTINUE]);
});

test("a headless run stays headless after a clear", async ($, on) => {
  const { state, clock } = setup(on, { percent: 95 });

  await $.session.start({ cwd: "/p", surface: null, isInteractive: false });

  await $.session.end({ reason: "clear", sessionId: "s1", resume: { id: "s1" } });

  expect(await runStep($, 1)).toEqual(STOP_CHUNKS);

  await $.turn.complete(END);

  await clock.settle();

  expect(state.compacts).toEqual([]);
  expect(state.order).toEqual(["/compact", CONTINUE]);
});

test("a prompt served before the queued /compact does not reach the model, and one continue prompt follows", async ($, on) => {
  const { state, clock } = setup(on, { percent: 95, holdCommand: true });

  await $.session.start({ cwd: "/p", surface: null, isInteractive: false });

  await runStep($, 1);

  await $.turn.complete(END);

  expect(await runStep($, 0)).toEqual(STOP_CHUNKS);

  await $.turn.complete(END);

  await clock.settle();

  expect(state.order).toEqual(["/compact"]);

  state.releaseCommand();

  await clock.settle();

  expect(state.requests).toBe(0);
  expect(state.order).toEqual(["/compact", CONTINUE]);
});

test("a failed /compact is logged and the headless run still continues", async ($, on) => {
  const { state, clock } = setup(on, { percent: 95, failCommand: true });

  await $.session.start({ cwd: "/p", surface: null, isInteractive: false });

  await runStep($, 1);

  await $.turn.complete(END);

  await clock.settle();

  expect(state.logs.some((l) => l.startsWith("compaction (requested) failed"))).toBe(true);
  expect(state.prompts).toEqual([CONTINUE]);

  expect(await runStep($, 0)).toEqual(CLAUDE_CHUNKS);
});

test("a stopped turn that a Stop hook keeps going is stopped again", async ($, on) => {
  const { state, clock } = setup(on, { percent: 95 });

  await $.session.start({ cwd: "/p", surface: "terminal", isInteractive: true });

  expect(await runStep($, 1)).toEqual(STOP_CHUNKS);

  expect(await runStep($, 2)).toEqual(STOP_CHUNKS);

  await $.turn.complete(END);

  await clock.settle();

  expect(state.requests).toBe(0);
  expect(state.compacts).toEqual([undefined]);
  expect(state.prompts).toEqual([CONTINUE]);
});

test("a clear during the compaction sends no continue prompt into the new conversation", async ($, on) => {
  const { state, clock } = setup(on, { percent: 95, holdCommand: true });

  await $.session.start({ cwd: "/p", surface: null, isInteractive: false });

  await runStep($, 1);

  await $.turn.complete(END);

  await clock.settle();

  await $.session.end({ reason: "clear", sessionId: "s1", resume: { id: "s1" } });

  state.releaseCommand();

  await clock.settle();

  expect(state.order).toEqual(["/compact"]);
});

test("after a stop the turn is not stopped again until the fill was seen below the limit", async ($, on) => {
  const { state, clock } = setup(on, { percent: 95, skip: true });

  await $.session.start({ cwd: "/p", surface: "terminal", isInteractive: true });

  expect(await runStep($, 1)).toEqual(STOP_CHUNKS);

  await $.turn.complete(END);

  await clock.settle();

  expect(await runStep($, 0)).toEqual(CLAUDE_CHUNKS);

  state.percent = 0;

  expect(await runStep($, 1)).toEqual(CLAUDE_CHUNKS);

  state.percent = 95;

  expect(await runStep($, 2)).toEqual(CLAUDE_CHUNKS);

  state.percent = 50;

  expect(await runStep($, 3)).toEqual(CLAUDE_CHUNKS);

  state.percent = 95;

  expect(await runStep($, 4)).toEqual(STOP_CHUNKS);

  expect(state.requests).toBe(4);
});

test("a stop at the hard limit keeps the instructions the compact tool queued and compacts once", async ($, on) => {
  const { state, clock } = setup(on, { percent: 95 });

  await $.session.start({ cwd: "/p", surface: "terminal", isInteractive: true });

  await $.tool.call({ tool: TOOL, instructions: "keep the plan" });

  expect(await runStep($, 1)).toEqual(STOP_CHUNKS);

  await $.turn.complete(END);

  await clock.settle();

  expect(state.compacts).toEqual(["keep the plan"]);
  expect(state.prompts).toEqual([CONTINUE]);
});

test("an aborted turn after a stop compacts nothing, and the next turn is stopped again", async ($, on) => {
  const { state, clock } = setup(on, { percent: 95 });

  await $.session.start({ cwd: "/p", surface: "terminal", isInteractive: true });

  expect(await runStep($, 1)).toEqual(STOP_CHUNKS);

  await $.turn.complete({ ...END, reason: "aborted", answer: "", isAborted: true });

  await clock.settle();

  expect(state.compacts).toEqual([]);
  expect(state.prompts).toEqual([]);

  expect(await runStep($, 0)).toEqual(STOP_CHUNKS);

  expect(state.requests).toBe(0);
});
