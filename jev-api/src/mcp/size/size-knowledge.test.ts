import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { learn, loadKnowledge, newKnowledge } from "./knowledge.ts";
import { DEFAULT_DENSITY, MAX_DENSITY, MIN_DENSITY, MIN_SAMPLE_TOKENS, PROMPT_OVERHEAD_TOKENS } from "./limits.ts";

const dirs: Array<string> = [];

function tempDir() {
  const d = mkdtempSync(join(tmpdir(), "jev-api-knowledge-"));

  dirs.push(d);

  return d;
}

afterEach(() => {
  for (const d of dirs.splice(0)) {
    rmSync(d, { recursive: true, force: true });
  }
});

const charsAt = (density: number, tokens: number): number => density * (tokens - PROMPT_OVERHEAD_TOKENS);

function stored(content: string) {
  const file = join(tempDir(), "density.json");

  writeFileSync(file, content);

  return file;
}

describe("loadKnowledge", () => {
  it("a missing file leaves the default density and marks the store as read", () => {
    const k = newKnowledge();

    loadKnowledge(k, join(tempDir(), "density.json"));

    expect(k).toMatchObject({ density: DEFAULT_DENSITY, persisted: DEFAULT_DENSITY, samples: 0, loaded: true });
  });

  it("without a data directory (CLAUDE_PLUGIN_DATA unset) the default density stays", () => {
    const k = newKnowledge();

    loadKnowledge(k, undefined);

    expect(k).toMatchObject({ density: DEFAULT_DENSITY, persisted: DEFAULT_DENSITY, samples: 0, loaded: true });
  });

  it("bad JSON leaves the default density", () => {
    const k = newKnowledge();

    loadKnowledge(k, stored("{nope"));

    expect(k).toMatchObject({ density: DEFAULT_DENSITY, persisted: DEFAULT_DENSITY, samples: 0 });
  });

  for (const [name, value] of [["out of range", { v: 99, n: 1 }], ["below 1", { v: 0.5, n: 1 }], ["not a number", { v: "x", n: 1 }], ["not finite", { v: null, n: 1 }], ["no object", 3], ["null", null]] as const) {
    it(`a stored density that is ${name} is ignored`, () => {
      const k = newKnowledge();

      loadKnowledge(k, stored(JSON.stringify(value)));

      expect(k).toMatchObject({ density: DEFAULT_DENSITY, persisted: DEFAULT_DENSITY, samples: 0 });
    });
  }

  it("a valid file sets the density, its samples and the persisted value", () => {
    const k = newKnowledge();

    loadKnowledge(k, stored(JSON.stringify({ v: 2, n: 10 })));

    expect(k).toMatchObject({ density: 2, persisted: 2, samples: 10 });
  });

  it("the edges 1 and 8 are valid densities", () => {
    for (const v of [MIN_DENSITY, MAX_DENSITY]) {
      const k = newKnowledge();

      loadKnowledge(k, stored(JSON.stringify({ v, n: 1 })));

      expect(k.density).toBe(v);
    }
  });

  it("a sample count that is no positive integer keeps the density without samples", () => {
    const k = newKnowledge();

    loadKnowledge(k, stored(JSON.stringify({ v: 2, n: 1.5 })));

    expect(k).toMatchObject({ density: 2, persisted: 2, samples: 0 });
  });

  it("the file is read once per process: a later change is not read again", () => {
    const file = stored(JSON.stringify({ v: 2, n: 10 }));
    const k = newKnowledge();

    loadKnowledge(k, file);

    writeFileSync(file, JSON.stringify({ v: 5, n: 20 }));

    loadKnowledge(k, file);

    expect(k.density).toBe(2);
  });
});

describe("learn", () => {
  it("ignores a prompt below the sample size and a token count that is not a number", () => {
    const dir = tempDir();
    const file = join(dir, "density.json");
    const k = newKnowledge();

    learn(k, 100_000, MIN_SAMPLE_TOKENS - 1, file);

    learn(k, 100_000, "1000", file);

    learn(k, 100_000, Number.NaN, file);

    expect(k).toEqual(newKnowledge());
    expect(readdirSync(dir)).toEqual([]);
  });

  it("folds a sample at the sample size into the density with the newest sample weighted 0.2", () => {
    const k = newKnowledge();

    learn(k, charsAt(4, MIN_SAMPLE_TOKENS), MIN_SAMPLE_TOKENS, undefined);

    expect(k.density).toBeCloseTo(3.2, 10);
    expect(k.samples).toBe(1);
  });

  it("clamps a sample above the highest density", () => {
    const k = newKnowledge();

    learn(k, charsAt(100, 1000), 1000, undefined);

    expect(k.density).toBeCloseTo(0.8 * 3 + 0.2 * MAX_DENSITY, 10);
  });

  it("clamps a sample below the lowest density", () => {
    const k = newKnowledge();

    learn(k, 0, 1000, undefined);

    expect(k.density).toBeCloseTo(0.8 * 3 + 0.2 * MIN_DENSITY, 10);
  });

  it("writes { v, n } only once the density moved more than a tenth, through a tmp file and a rename", async () => {
    const dir = tempDir();
    const file = join(dir, "density.json");
    const k = newKnowledge();

    learn(k, charsAt(4, 1000), 1000, file);

    expect(k.persisted).toBe(3);

    learn(k, charsAt(4, 1000), 1000, file);

    expect(k.persisted).toBe(k.density);

    await vi.waitFor(() => expect(existsSync(file)).toBe(true));

    expect(JSON.parse(readFileSync(file, "utf8"))).toMatchObject({ v: expect.closeTo(3.36, 10), n: 2 });

    await vi.waitFor(() => expect(readdirSync(dir)).toEqual(["density.json"]));
  });

  it("creates a missing data directory before the write", async () => {
    const file = join(tempDir(), "data", "nested", "density.json");
    const k = newKnowledge();

    learn(k, charsAt(100, 1000), 1000, file);

    await vi.waitFor(() => expect(existsSync(file)).toBe(true));

    expect(JSON.parse(readFileSync(file, "utf8"))).toMatchObject({ v: expect.closeTo(4, 10), n: 1 });
  });

  it("writes nothing without a data directory and still learns", () => {
    const k = newKnowledge();

    learn(k, charsAt(100, 1000), 1000, undefined);

    expect(k.density).toBeCloseTo(4, 10);
    expect(k.persisted).toBe(k.density);
  });

  it("a failing write never fails the call", async () => {
    const dir = tempDir();
    const blocker = join(dir, "file");

    writeFileSync(blocker, "x");

    const file = join(blocker, "density.json");
    const k = newKnowledge();

    expect(() => learn(k, charsAt(100, 1000), 1000, file)).not.toThrow();
    expect(k.samples).toBe(1);

    await expect(mkdir(dirname(file), { recursive: true })).rejects.toThrow("EEXIST");

    expect(existsSync(file)).toBe(false);
  });
});
