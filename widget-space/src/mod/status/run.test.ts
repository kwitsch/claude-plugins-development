import { describe, expect, it } from "vitest";
import { newStatusState, statusRunner, TICK_MS } from "./run.ts";
import type { StatusDeps } from "./run.ts";

function deps(over: Partial<StatusDeps> = {}) {
  const log: Array<string> = [];
  const timers: Array<{ ms: number; run: () => void; cancelled: boolean }> = [];
  let saves = 0;

  const value: StatusDeps = {
    cwd: async () => "/tmp/x",
    usage: async () => ({ context: { percent: 1 } }),
    exists: async () => false,
    read: async () => "",
    readStore: async () => [],
    saveHidden: async () => {},
    saveSeeded: async () => {},
    save: async () => {
      saves++;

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

  return { value, log, timers, saves: () => saves };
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
