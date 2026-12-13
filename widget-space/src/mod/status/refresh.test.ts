import { describe, expect, it } from "vitest";
import type { Widget } from "../registry/registry.js";
import { contextPercent, refreshStatus } from "./refresh.js";
import type { StatusIo } from "./refresh.js";
import type { Usage } from "./types.js";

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
    readStore: async () => [],
    saveHidden: async () => {},
    saveSeeded: async () => {},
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
  it("saves the six widgets once, then only the ones whose content changed", async () => {
    const { value, saved } = io();
    const cache = new Map<string, string>();

    expect(await refreshStatus(value, cache)).toBe(6);

    expect(saved.map((w) => w.id)).toEqual(["folder", "branch", "context", "five-hour", "seven-day", "context-info"]);

    expect(await refreshStatus(value, cache)).toBe(0);

    const next = io({ usage: async () => usage({ context: { percent: 90 } }) });

    expect(await refreshStatus(next.value, cache)).toBe(2);

    expect(next.saved.map((w) => w.id)).toEqual(["context", "context-info"]);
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

    expect(saved).toEqual(["folder", "branch", "context", "five-hour", "seven-day", "context-info"]);
    expect(cache.has("widget-space/branch")).toBe(false);
    expect(cache.has("widget-space/folder")).toBe(true);
  });

  it("seeds the default-hidden widgets only with an empty cache and sends the context infobar widget as text", async () => {
    const seeds: Array<string> = [];
    const { value, saved } = io({ saveSeeded: async (list) => void seeds.push(...list) });
    const cache = new Map<string, string>();

    await refreshStatus(value, cache);

    await refreshStatus(value, cache);

    expect(seeds).toEqual(["widget-space/context-info"]);

    expect(saved.at(-1)).toMatchObject({ id: "context-info", category: "infobar", kind: "infotext", text: "\u{1F4BE} 42%" });
  });

  it("saves nothing when seeding fails and retries the seeding at the next call", async () => {
    let fail = true;

    const { value, saved } = io({
      readStore: async () => {
        if (fail) {
          throw new Error("store refused");
        }

        return [];
      },
    });

    const cache = new Map<string, string>();

    await expect(refreshStatus(value, cache)).rejects.toThrow("store refused");

    expect(saved).toEqual([]);

    fail = false;

    expect(await refreshStatus(value, cache)).toBe(6);
  });

  it("rejects when a read fails and saves nothing", async () => {
    const { value, saved } = io({
      usage: async () => {
        throw new Error("usage refused");
      },
    });

    await expect(refreshStatus(value, new Map())).rejects.toThrow("usage refused");

    expect(saved).toEqual([]);
  });
});
