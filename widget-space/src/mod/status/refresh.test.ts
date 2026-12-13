import { describe, expect, it } from "vitest";
import type { Widget } from "../registry.ts";
import { contextPercent, refreshStatus } from "./refresh.ts";
import type { StatusIo } from "./refresh.ts";
import type { Usage } from "./types.ts";

const usage = (u: Partial<Usage> = {}): Usage => ({ context: { percent: 42 }, rateLimits: [{ kind: "five_hour", percentUsed: 10 }, { kind: "seven_day", percentUsed: 20 }], ...u });

function io(over: Partial<StatusIo> = {}) {
  const saved: Array<Widget> = [];

  const value: StatusIo = {
    cwd: async () => "/r",
    usage: async () => usage(),
    exists: async (path) => path === "/r/.git/HEAD",
    read: async (path) => {
      if (path === "/r/.git/HEAD") {
        return "ref: refs/heads/main\n";
      }

      throw new Error("ENOENT");
    },
    save: async (w) => {
      saved.push(w);

      return { result: "ok" };
    },
    ...over,
  };

  return { value, saved };
}

describe("contextPercent", () => {
  it("prefers the percent, else tokens over the window, else nothing", () => {
    expect(contextPercent({ context: { percent: 12 } })).toBe(12);
    expect(contextPercent({ context: { percent: null, tokens: 50, window: 200 } })).toBe(25);
    expect(contextPercent({ context: { window: 200 } })).toBe(0);
    expect(contextPercent({ context: {} })).toBeUndefined();
  });
});

describe("refreshStatus", () => {
  it("saves the five widgets once, then only the ones whose content changed", async () => {
    const { value, saved } = io();
    const cache = new Map<string, string>();

    expect(await refreshStatus(value, cache)).toBe(5);

    expect(saved.map((w) => w.id)).toEqual(["folder", "branch", "context", "five-hour", "seven-day"]);

    expect(await refreshStatus(value, cache)).toBe(0);

    const next = io({ usage: async () => usage({ context: { percent: 90 } }) });

    expect(await refreshStatus(next.value, cache)).toBe(1);

    expect(next.saved.map((w) => w.id)).toEqual(["context"]);
  });

  it("does not cache a widget whose save is denied, keeps saving the others and throws afterwards", async () => {
    const saved: Array<string> = [];
    const cache = new Map<string, string>();

    const { value } = io({
      save: async (w) => {
        saved.push(w.id);

        return w.id === "branch" ? { deny: "too many widgets" } : { result: "ok" };
      },
    });

    await expect(refreshStatus(value, cache)).rejects.toThrow("too many widgets");

    expect(saved).toEqual(["folder", "branch", "context", "five-hour", "seven-day"]);
    expect(cache.has("widget-space/branch")).toBe(false);
    expect(cache.has("widget-space/folder")).toBe(true);
  });

  it("rejects when a read fails and saves nothing", async () => {
    const { value, saved } = io({ usage: async () => {
      throw new Error("usage refused");
    } });

    await expect(refreshStatus(value, new Map())).rejects.toThrow("usage refused");

    expect(saved).toEqual([]);
  });
});
