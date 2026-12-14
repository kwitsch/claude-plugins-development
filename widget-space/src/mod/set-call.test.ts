import { expect, it } from "vitest";
import { register } from "./register.js";
import { flipChecked, restoreChecked, saveWidget } from "./registry/widget-write.js";
import type { Memory } from "./registry/widget-write.js";
import { SET_TOOL_FULL } from "./spec.js";

type Answer = { result?: string; deny?: string };

type Hook = (...args: Array<unknown>) => Promise<Answer>;

type Ref = { key: string };

function hooksOf() {
  const hooks = new Map<string, Hook>();

  const on = (name: string, ...rest: Array<Hook>) => {
    const hook = rest.at(-1);

    if (hook && !hooks.has(name)) {
      hooks.set(name, hook);
    }
  };

  register(on);

  return (event: string) => {
    const hook = hooks.get(event);

    if (!hook) {
      throw new Error(`register added no ${event} hook`);
    }

    return hook;
  };
}

const hookOf = (event: string) => hooksOf()(event);

function fakeEngine(misses = 0, seed: Array<unknown> = []) {
  const values = new Map<string, unknown>();
  const snapshot = new Map<string, unknown>();
  const logs: Array<string> = [];
  const calls: Array<Record<string, unknown>> = [];
  const w = { sets: 0, values, logs, calls, answer: async (_input: Record<string, unknown>): Promise<{ deny?: string; isError?: boolean }> => ({}) };
  let missed = 0;

  if (seed.length > 0) {
    snapshot.set("widgets", seed);
  }

  const $ = {
    state: {
      get: async (ref: Ref) => ({ value: snapshot.get(ref.key), version: 0 }),
      set: async (ref: Ref, value: unknown) => {
        w.sets += 1;

        if (missed < misses) {
          missed += 1;

          return { isSet: false, version: 9 };
        }

        values.set(ref.key, value);

        return { isSet: true, version: w.sets };
      },
    },
    tool: {
      call: async (input: Record<string, unknown>) => {
        calls.push(input);

        return w.answer(input);
      },
    },
    ui: {
      log: (text: string, opts?: { to?: string }) => {
        if (opts?.to === "transcript") {
          logs.push(text);
        }
      },
    },
  };

  return { $, w };
}

const EFFORT = { id: "effort", title: "Effort band", category: "toolbar", kind: "statustext", parts: [{ text: "low ", color: "blue", bold: true }] };

const call = async (origin: { plugin: string } | undefined) => {
  const { $, w } = fakeEngine();
  const answer = await hookOf("tool.call")($, { tool: SET_TOOL_FULL, ...EFFORT }, Object.assign(async () => ({ deny: "beneath" }), { origin }));

  return { answer, w };
};

it("a plugin's set_widget call is stored under its owner and answered ok", async () => {
  const { answer, w } = await call({ plugin: "jevfort" });

  expect(answer).toEqual({ result: "ok" });
  expect(w.values.get("widgets")).toEqual([{ plugin: "jevfort", id: "effort", title: "Effort band", category: "toolbar", kind: "statustext", parts: [{ text: "low ", color: "blue", bold: true }] }]);
});

for (const origin of [undefined, { plugin: "engine" }, { plugin: "widget-space" }]) {
  it(`a call from ${origin?.plugin ?? "no origin"} is denied and writes nothing`, async () => {
    const { answer, w } = await call(origin);

    expect(answer).toEqual({ deny: "set_widget: only plugins can set widgets" });
    expect(w.sets).toBe(0);
  });
}

it("writes of one dispatch snapshot keep each other: the engine's reads stay stale", async () => {
  const { $, w } = fakeEngine();
  const hook = hookOf("tool.call");
  const next = Object.assign(async () => ({ deny: "beneath" }), { origin: { plugin: "jevfort" } });

  const answers = await Promise.all([hook($, { tool: SET_TOOL_FULL, ...EFFORT }, next), hook($, { tool: SET_TOOL_FULL, ...EFFORT, id: "second" }, next)]);

  expect(answers).toEqual([{ result: "ok" }, { result: "ok" }]);
  expect(w.sets).toBe(2);
  expect(w.values.get("widgets")).toHaveLength(2);
});

it("a missed compare-and-set denies at once and the next dispatch re-reads and lands", async () => {
  const { $, w } = fakeEngine(1);
  const hook = hookOf("tool.call");
  const next = Object.assign(async () => ({ deny: "beneath" }), { origin: { plugin: "jevfort" } });

  const first = await hook($, { tool: SET_TOOL_FULL, ...EFFORT }, next);

  expect(first.deny).toContain("the widgets changed under the write, try again");
  expect(w.sets).toBe(1);
  expect(w.values.has("widgets")).toBe(false);

  expect(await hook($, { tool: SET_TOOL_FULL, ...EFFORT }, next)).toEqual({ result: "ok" });
  expect(w.sets).toBe(2);
});

const BOX = { plugin: "jevfort", id: "box", title: "Box", category: "toolbar", kind: "checkbox", label: "Run", checked: false, onChanged: { tool: "mcp__jevfort__toggle", input: { scope: "a" } } };

const NOTE = { plugin: "jevfort", id: "effort", title: "Effort band", category: "toolbar", kind: "statustext", parts: [{ text: "low " }] };

const freshMemory = (): Memory => ({ list: undefined, version: 0, chain: Promise.resolve(), carry: undefined });

const written = (w: { values: Map<string, unknown> }) => w.values.get("widgets") as Array<{ checked: boolean; label: string }>;

it("flipChecked writes the flipped copy and resolves the very object it wrote", async () => {
  const { $, w } = fakeEngine(0, [BOX]);

  const flipped = await flipChecked($, freshMemory(), "jevfort/box");

  expect(flipped).toEqual({ ...BOX, checked: true });
  expect(written(w)[0]).toBe(flipped);
  expect(w.sets).toBe(1);
});

it("two flips at once each flip once: the new value is decided inside the chain", async () => {
  const { $, w } = fakeEngine(0, [BOX]);
  const memory = freshMemory();

  const both = await Promise.all([flipChecked($, memory, "jevfort/box"), flipChecked($, memory, "jevfort/box")]);

  expect(both.map((b) => b?.checked)).toEqual([true, false]);
  expect(written(w)[0]?.checked).toBe(false);
  expect(w.sets).toBe(2);
});

it("flipChecked resolves undefined and writes nothing for a missing ref or a widget that is no checkbox", async () => {
  const { $, w } = fakeEngine(0, [BOX, NOTE]);
  const memory = freshMemory();

  expect(await flipChecked($, memory, "jevfort/nope")).toBeUndefined();
  expect(await flipChecked($, memory, "jevfort/effort")).toBeUndefined();
  expect(w.sets).toBe(0);
});

it("a missed compare-and-set on the flip rejects and the chain stays alive", async () => {
  const { $, w } = fakeEngine(1, [BOX]);
  const memory = freshMemory();

  await expect(flipChecked($, memory, "jevfort/box")).rejects.toThrow("the widgets changed under the write, try again");

  expect((await flipChecked($, memory, "jevfort/box"))?.checked).toBe(true);
  expect(w.sets).toBe(2);
});

it("restoreChecked writes the previous value back while nothing replaced the flipped entry", async () => {
  const { $, w } = fakeEngine(0, [BOX]);
  const memory = freshMemory();

  const flipped = await flipChecked($, memory, "jevfort/box");

  if (flipped === undefined) {
    throw new Error("the flip resolved nothing");
  }

  expect(await restoreChecked($, memory, flipped)).toEqual(BOX);
  expect(written(w)).toEqual([BOX]);
  expect(w.sets).toBe(2);
});

it("restoreChecked skips when the owner registered the widget again meanwhile, even with the same checked value", async () => {
  const { $, w } = fakeEngine(0, [BOX]);
  const memory = freshMemory();

  const flipped = await flipChecked($, memory, "jevfort/box");

  if (flipped === undefined) {
    throw new Error("the flip resolved nothing");
  }

  await saveWidget($, memory, { ...BOX, label: "New label", checked: true } as never);

  expect(await restoreChecked($, memory, flipped)).toBeUndefined();
  expect(w.sets).toBe(2);
  expect(written(w)).toEqual([{ ...BOX, label: "New label", checked: true }]);
});

it("restoreChecked skips when a later flip replaced the entry", async () => {
  const { $, w } = fakeEngine(0, [BOX]);
  const memory = freshMemory();

  const first = await flipChecked($, memory, "jevfort/box");

  await flipChecked($, memory, "jevfort/box");

  if (first === undefined) {
    throw new Error("the flip resolved nothing");
  }

  expect(await restoreChecked($, memory, first)).toBeUndefined();
  expect(w.sets).toBe(2);
  expect(written(w)[0]?.checked).toBe(false);
});

const BOX_INPUT = { id: "box", title: "Box", category: "toolbar", kind: "checkbox", label: "Run", checked: false, onChanged: { tool: "mcp__jevfort__toggle", input: { scope: "a" } } };

const OWNER_NEXT = Object.assign(async () => ({ deny: "beneath" }), { origin: { plugin: "jevfort" } });

const PRESS = { element: "w:jevfort/box" };

const TOGGLE_CALL = { scope: "a", tool: "mcp__jevfort__toggle" };

function pressEnv(seed: Array<unknown> = [{ plugin: "jevfort", ...BOX_INPUT }], misses = 0) {
  const { $, w } = fakeEngine(misses, seed);
  const hook = hooksOf();

  return {
    $,
    w,
    press: () => hook("ui.press")($, PRESS, async () => ({})),
    set: (over: Record<string, unknown>) => hook("tool.call")($, { tool: SET_TOOL_FULL, ...BOX_INPUT, ...over }, OWNER_NEXT),
  };
}

it("an owner update through set_widget replaces the checkbox in place and keeps its position", async () => {
  const { $, w } = fakeEngine();
  const hook = hooksOf()("tool.call");

  await hook($, { tool: SET_TOOL_FULL, ...EFFORT }, OWNER_NEXT);
  await hook($, { tool: SET_TOOL_FULL, ...BOX_INPUT }, OWNER_NEXT);
  await hook($, { tool: SET_TOOL_FULL, ...BOX_INPUT, checked: true }, OWNER_NEXT);

  const list = w.values.get("widgets") as Array<{ id: string; plugin: string; checked: boolean }>;

  expect(list.map((e) => e.id)).toEqual(["effort", "box"]);
  expect(list[1]).toMatchObject({ plugin: "jevfort", id: "box", checked: true });
});

it("another plugin registering the same id adds its own widget and leaves the first untouched", async () => {
  const { $, w } = fakeEngine();
  const hook = hooksOf()("tool.call");
  const other = Object.assign(async () => ({ deny: "beneath" }), { origin: { plugin: "taskflow" } });

  await hook($, { tool: SET_TOOL_FULL, ...BOX_INPUT }, OWNER_NEXT);
  await hook($, { tool: SET_TOOL_FULL, ...BOX_INPUT, checked: true, onChanged: { tool: "mcp__taskflow__toggle" } }, other);

  const list = w.values.get("widgets") as Array<{ plugin: string; checked: boolean }>;

  expect(list).toHaveLength(2);
  expect(list[0]).toEqual({ plugin: "jevfort", ...BOX_INPUT });
  expect(list[1]).toMatchObject({ plugin: "taskflow", checked: true });
});

it("a checkbox whose onChanged tool is another plugin's is denied with the pinned text and writes nothing", async () => {
  const env = pressEnv([]);

  expect(await env.set({ onChanged: { tool: "mcp__other__toggle" } })).toEqual({ deny: "set_widget: onChanged.tool must be a tool of the calling plugin: mcp__jevfort__<name>" });
  expect(env.w.sets).toBe(0);
});

it("a press flips an unchecked checkbox to checked and the owner's tool sees checked: true", async () => {
  const env = pressEnv();

  await env.press();

  expect((env.w.values.get("widgets") as Array<{ checked: boolean }>)[0]?.checked).toBe(true);
  expect(env.w.calls).toEqual([{ ...TOGGLE_CALL, checked: true }]);
  expect(env.w.logs).toEqual([]);
});

it("a press flips a checked checkbox to unchecked and the owner's tool sees checked: false", async () => {
  const env = pressEnv([{ plugin: "jevfort", ...BOX_INPUT, checked: true }]);

  await env.press();

  expect((env.w.values.get("widgets") as Array<{ checked: boolean }>)[0]?.checked).toBe(false);
  expect(env.w.calls).toEqual([{ ...TOGGLE_CALL, checked: false }]);
});

const failedCalls: Array<[string, () => Promise<{ deny?: string; isError?: boolean }>, string]> = [
  ["a denied call", async () => ({ deny: "nope" }), "widget-space: Box failed: nope"],
  ["an error result", async () => ({ isError: true }), "widget-space: Box failed: the tool reported an error"],
  [
    "a rejected call",
    async () => {
      throw new Error("boom");
    },
    "widget-space: Box failed: boom",
  ],
];

for (const [name, answer, line] of failedCalls) {
  it(`${name} restores the written widgets to the original value and writes the failed line`, async () => {
    const env = pressEnv();

    env.w.answer = answer;

    await env.press();

    expect(env.w.values.get("widgets")).toEqual([{ plugin: "jevfort", ...BOX_INPUT }]);
    expect(env.w.sets).toBe(2);
    expect(env.w.logs).toEqual([line]);
  });
}

it("an owner that registers the widget again from inside the failing call is not overwritten by the restore", async () => {
  const env = pressEnv();

  env.w.answer = async () => {
    await env.set({ label: "New label", checked: true });

    return { deny: "nope" };
  };

  await env.press();

  expect(env.w.values.get("widgets")).toEqual([{ plugin: "jevfort", ...BOX_INPUT, label: "New label", checked: true }]);
  expect(env.w.sets).toBe(2);
  expect(env.w.logs).toEqual(["widget-space: Box failed: nope"]);
});

it("a second press while the owner call runs is ignored, a press after it settles flips again", async () => {
  const env = pressEnv();

  await Promise.all([env.press(), env.press()]);

  expect((env.w.values.get("widgets") as Array<{ checked: boolean }>)[0]?.checked).toBe(true);
  expect(env.w.calls).toHaveLength(1);
  expect(env.w.sets).toBe(1);

  await env.press();

  expect((env.w.values.get("widgets") as Array<{ checked: boolean }>)[0]?.checked).toBe(false);
  expect(env.w.calls).toHaveLength(2);
});

it("a missed compare-and-set on the flip writes the failed line and does not call the owner", async () => {
  const env = pressEnv(undefined, 1);

  await env.press();

  expect(env.w.logs).toEqual(["widget-space: Box failed: the widgets changed under the write, try again"]);
  expect(env.w.calls).toEqual([]);
  expect(env.w.values.has("widgets")).toBe(false);
});

it("a press on a hidden checkbox flips nothing, calls nothing and writes no transcript line", async () => {
  const env = pressEnv();
  const state = { ...env.$.state, get: async (ref: Ref) => (ref.key === "hidden" ? { value: ["jevfort/box"], version: 0 } : env.$.state.get(ref)) };
  const hook = hooksOf();

  await hook("ui.press")({ ...env.$, state }, PRESS, async () => ({}));

  expect(env.w.sets).toBe(0);
  expect(env.w.calls).toEqual([]);
  expect(env.w.logs).toEqual([]);
});
