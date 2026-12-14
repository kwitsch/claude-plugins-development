import { expect, it } from "vitest";
import { register } from "./register.js";
import { flipChecked, restoreChecked, saveWidget } from "./registry/widget-write.js";
import type { Memory } from "./registry/widget-write.js";
import { SET_TOOL_FULL } from "./spec.js";

type Answer = { result?: string; deny?: string };

type Hook = (...args: Array<unknown>) => Promise<Answer>;

type Ref = { key: string };

function hookOf(event: string) {
  const hooks = new Map<string, Hook>();

  const on = (name: string, ...rest: Array<Hook>) => {
    const hook = rest.at(-1);

    if (hook && !hooks.has(name)) {
      hooks.set(name, hook);
    }
  };

  register(on);

  const hook = hooks.get(event);

  if (!hook) {
    throw new Error(`register added no ${event} hook`);
  }

  return hook;
}

function fakeEngine(misses = 0, seed: Array<unknown> = []) {
  const values = new Map<string, unknown>();
  const snapshot = new Map<string, unknown>();
  const w = { sets: 0, values };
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
    ui: { log: () => undefined },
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
