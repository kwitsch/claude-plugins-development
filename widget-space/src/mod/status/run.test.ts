import { describe, expect, it } from "vitest";
import type { Widget } from "../registry/registry.js";
import type { Reading } from "./limits.js";
import { newStatusState, statusRunner, TICK_MS } from "./run.js";
import type { StatusDeps } from "./run.js";

function deps(over: Partial<StatusDeps> = {}) {
  const log: Array<string> = [];
  const timers: Array<{ ms: number; run: () => void; cancelled: boolean }> = [];
  const widgets: Array<Widget> = [];
  const waiting = new Map<string, Array<(w: Widget) => void>>();
  const saved: Array<Reading> = [];
  let stored: Reading | undefined;
  let saves = 0;

  const value: StatusDeps = {
    cwd: async () => "/tmp/x",
    usage: async () => ({ context: { percent: 1 } }),
    exists: async () => false,
    read: async () => "",
    readStore: async () => [],
    saveHidden: async () => {},
    saveSeeded: async () => {},
    now: async () => 1000,
    readLimits: async () => stored,
    saveLimits: async (reading) => {
      stored = reading;

      saved.push(reading);
    },
    save: async (w) => {
      saves++;

      widgets.push(w);

      for (const resolve of waiting.get(w.id) ?? []) {
        resolve(w);
      }

      waiting.delete(w.id);

      return { result: "ok" };
    },
    every: (ms, run) => {
      const t = { ms, run, cancelled: false };

      timers.push(t);

      return { cancel: () => void (t.cancelled = true) };
    },
    debug: (text) => void log.push(text),
    ...over,
  };

  const nextSave = (id: string) =>
    new Promise<Widget>((resolve) => {
      waiting.set(id, [...(waiting.get(id) ?? []), resolve]);
    });

  return { value, log, timers, widgets, saved, setStored: (reading: Reading) => void (stored = reading), nextSave, saves: () => saves };
}

describe("statusRunner", () => {
  it("start refreshes, arms the timer once and tick does not arm a second one", async () => {
    const d = deps();
    const state = newStatusState();
    const runner = statusRunner(state, d.value);

    await runner.start();

    expect(d.saves()).toBe(6);
    expect(d.timers.map((t) => t.ms)).toEqual([TICK_MS]);

    await runner.tick();

    expect(d.timers).toHaveLength(1);
    expect(d.saves()).toBe(6);
  });

  it("start cancels the old timer and drops the cache so the widgets are sent again", async () => {
    const d = deps();
    const runner = statusRunner(newStatusState(), d.value);

    await runner.start();

    await runner.start();

    expect(d.timers.map((t) => t.cancelled)).toEqual([true, false]);
    expect(d.saves()).toBe(12);
  });

  it("stop cancels the timer", async () => {
    const d = deps();
    const runner = statusRunner(newStatusState(), d.value);

    await runner.start();

    runner.stop();

    expect(d.timers[0]?.cancelled).toBe(true);
  });

  it("logs a failed refresh and a rejected timer arming, and skips a refresh while one runs", async () => {
    const d = deps({
      usage: async () => {
        throw new Error("no usage");
      },
      every: () => {
        throw new Error("no clock");
      },
    });

    const runner = statusRunner(newStatusState(), d.value);

    await Promise.all([runner.tick(), runner.tick()]);

    expect(d.log).toEqual(["arming the statusbar timer failed: no clock", "arming the statusbar timer failed: no clock", "refreshing the statusbar widgets failed: no usage"]);
  });
});

const five = (percentUsed: number) => ({ kind: "five_hour", percentUsed });

describe("statusRunner shared limits", () => {
  it("shows a newer reading from the store at the next timer tick while usage() stays frozen", async () => {
    const d = deps({ usage: async () => ({ context: { percent: 1 }, rateLimits: [five(10)] }) });
    const runner = statusRunner(newStatusState(), d.value);

    await runner.start();

    expect(JSON.stringify(d.widgets.find((w) => w.id === "five-hour"))).toContain("\u{1F554} 10%");

    d.setStored({ at: 5000, rateLimits: [{ kind: "five_hour", percentUsed: 70 }] });

    const next = d.nextSave("five-hour");

    d.timers[0]?.run();

    expect(JSON.stringify(await next)).toContain("\u{1F554} 70%");

    expect(d.saved).toEqual([]);
  });

  it("publishes a change of the own reading and keeps the stamp across a second start", async () => {
    let percent = 10;
    const d = deps({ usage: async () => ({ context: { percent: 1 }, rateLimits: [five(percent)] }) });
    const state = newStatusState();
    const runner = statusRunner(state, d.value);

    await runner.start();

    const first = state.own.current;

    percent = 20;

    await runner.start();

    expect(d.saved).toEqual([{ at: 1000, rateLimits: [{ kind: "five_hour", percentUsed: 20 }] }]);
    expect(state.own.current).not.toBe(first);

    const kept = state.own.current;

    await runner.start();

    expect(state.own.current).toBe(kept);
  });

  it("does not fail the refresh when reading the store rejects, and still saves the own value", async () => {
    const d = deps({
      usage: async () => ({ context: { percent: 1 }, rateLimits: [five(10)] }),
      readLimits: async () => {
        throw new Error("boom");
      },
    });

    const runner = statusRunner(newStatusState(), d.value);

    await runner.start();

    expect(d.log).toEqual(["reading the shared limits failed: boom"]);
    expect(d.saves()).toBe(6);
    expect(JSON.stringify(d.widgets.find((w) => w.id === "five-hour"))).toContain("\u{1F554} 10%");
  });
});

describe("statusRunner overlap", () => {
  it("runs a refresh asked during another one again, so the new state is read", async () => {
    let cwd = "/tmp/a";
    const opens: Array<() => void> = [];

    const wait = new Promise<void>((resolve) => {
      opens.push(resolve);
    });

    const names: Array<string> = [];

    const d = deps({
      cwd: async () => {
        const seen = cwd;

        await wait;

        return seen;
      },
      save: async (w) => {
        names.push(JSON.stringify(w.id === "folder" ? w : ""));

        return { result: "ok" };
      },
    });

    const runner = statusRunner(newStatusState(), d.value);

    const first = runner.tick();

    cwd = "/tmp/b";

    await runner.tick();

    opens[0]?.();

    await first;

    expect(names.filter((n) => n.includes("/tmp/b") || n.includes("\u{1F4C2} b"))).not.toEqual([]);
  });
});
