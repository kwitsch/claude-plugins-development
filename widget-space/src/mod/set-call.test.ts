import { expect, it } from "vitest";
import { register } from "./register.ts";
import { SET_TOOL_FULL } from "./spec.ts";

type Answer = { result?: string; deny?: string };

type Hook = (...args: Array<unknown>) => Promise<Answer>;

type Stored = { value: unknown; version: number };

type Ref = { key: string };

type SetOptions = { ifVersion?: number };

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

function fakeEngine(misses: number) {
  const values = new Map<string, Stored>();
  const w = { attempts: 0, values };

  const $ = {
    state: {
      get: async (ref: Ref) => values.get(ref.key) ?? { value: undefined, version: 0 },
      set: async (ref: Ref, value: unknown, options?: SetOptions) => {
        w.attempts += 1;

        const now = values.get(ref.key) ?? { value: undefined, version: 0 };

        if (w.attempts <= misses || options?.ifVersion !== now.version) {
          return { isSet: false, version: now.version };
        }

        values.set(ref.key, { value, version: now.version + 1 });

        return { isSet: true, version: now.version + 1 };
      },
    },
    ui: { log: () => undefined },
  };

  return { $, w };
}

const EFFORT = { id: "effort", title: "Effort band", kind: "statustext", parts: [{ text: "low ", color: "blue", bold: true }] };

const call = async (misses: number, origin: { plugin: string } | undefined) => {
  const { $, w } = fakeEngine(misses);
  const answer = await hookOf("tool.call")($, { tool: SET_TOOL_FULL, ...EFFORT }, Object.assign(async () => ({ deny: "beneath" }), { origin }));

  return { answer, w };
};

it("a plugin's set_widget call is stored under its owner and answered ok", async () => {
  const { answer, w } = await call(0, { plugin: "jevfort" });

  expect(answer).toEqual({ result: "ok" });
  expect(w.values.get("widgets")?.value).toEqual([{ plugin: "jevfort", id: "effort", title: "Effort band", kind: "statustext", parts: [{ text: "low ", color: "blue", bold: true }] }]);
});

for (const origin of [undefined, { plugin: "engine" }, { plugin: "widget-space" }]) {
  it(`a call from ${origin?.plugin ?? "no origin"} is denied and writes nothing`, async () => {
    const { answer, w } = await call(0, origin);

    expect(answer).toEqual({ deny: "set_widget: only plugins can set widgets" });
    expect(w.attempts).toBe(0);
  });
}

it("an ifVersion miss is retried with a fresh read", async () => {
  const { answer, w } = await call(2, { plugin: "jevfort" });

  expect(answer).toEqual({ result: "ok" });
  expect(w.attempts).toBe(3);
});

it("after WRITE_TRIES misses the call is answered busy", async () => {
  const { answer, w } = await call(5, { plugin: "jevfort" });

  expect(answer).toEqual({ deny: "set_widget: busy, try again" });
  expect(w.attempts).toBe(5);
});

it("the fifth attempt still lands", async () => {
  const { answer, w } = await call(4, { plugin: "jevfort" });

  expect(answer).toEqual({ result: "ok" });
  expect(w.attempts).toBe(5);
});
