import { describe, expect, it } from "vitest";
import { DEFAULT_HIDDEN, seedDefaults } from "./seed.ts";
import type { SeedIo } from "./seed.ts";

function io(store: { hidden?: Array<string>; seeded?: Array<string> }, over: Partial<SeedIo> = {}) {
  const writes: Array<[string, Array<string>]> = [];

  const value: SeedIo = {
    readStore: async (key) => store[key] ?? [],
    saveHidden: async (h) => void writes.push(["hidden", h]),
    saveSeeded: async (s) => void writes.push(["seeded", s]),
    ...over,
  };

  return { value, writes };
}

describe("seedDefaults", () => {
  it("hides the context infobar widget by default", () => {
    expect(DEFAULT_HIDDEN).toEqual(["widget-space/context-info"]);
  });

  it("hides a fresh ref and marks it seeded, hidden first", async () => {
    const { value, writes } = io({ hidden: ["a/b"], seeded: [] });

    expect(await seedDefaults(value)).toBe(1);

    expect(writes).toEqual([["hidden", ["a/b", "widget-space/context-info"]], ["seeded", ["widget-space/context-info"]]]);
  });

  it("writes nothing once the ref was seeded, so a shown widget stays shown", async () => {
    const { value, writes } = io({ hidden: [], seeded: ["widget-space/context-info"] });

    expect(await seedDefaults(value)).toBe(0);

    expect(writes).toEqual([]);
  });

  it("does not duplicate a ref that is already hidden", async () => {
    const { value, writes } = io({ hidden: ["widget-space/context-info"], seeded: undefined });

    await seedDefaults(value);

    expect(writes[0]).toEqual(["hidden", ["widget-space/context-info"]]);
  });

  it("rejects without marking the ref seeded when saving the hidden refs fails", async () => {
    const { value, writes } = io({}, {
      saveHidden: async () => {
        throw new Error("no store");
      },
    });

    await expect(seedDefaults(value)).rejects.toThrow("no store");

    expect(writes).toEqual([]);
  });
});
