import { expect, it } from "vitest";
import { register } from "./register.ts";
import { SET_TOOL_FULL } from "./spec.ts";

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

function fakeEngine(misses = 0) {
  const values = new Map<string, unknown>();
  const snapshot = new Map<string, unknown>();
  const w = { sets: 0, values };
  let missed = 0;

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

const EFFORT = { id: "effort", title: "Effort band", category: "AbovePrompt", kind: "statustext", parts: [{ text: "low ", color: "blue", bold: true }] };

const call = async (origin: { plugin: string } | undefined) => {
  const { $, w } = fakeEngine();
  const answer = await hookOf("tool.call")($, { tool: SET_TOOL_FULL, ...EFFORT }, Object.assign(async () => ({ deny: "beneath" }), { origin }));

  return { answer, w };
};

it("a plugin's set_widget call is stored under its owner and answered ok", async () => {
  const { answer, w } = await call({ plugin: "jevfort" });

  expect(answer).toEqual({ result: "ok" });
  expect(w.values.get("widgets")).toEqual([{ plugin: "jevfort", id: "effort", title: "Effort band", category: "AbovePrompt", kind: "statustext", parts: [{ text: "low ", color: "blue", bold: true }] }]);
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
