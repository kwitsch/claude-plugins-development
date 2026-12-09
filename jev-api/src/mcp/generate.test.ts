// oxlint-disable landmines/no-test-doubles -- the real provider needs a Claude Code login; the spawn hook and the settings it receives are what is under test
import type { ChildProcess } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

type Spawn = (options: { command: string; args: Array<string>; cwd: undefined; env: NodeJS.ProcessEnv; signal: AbortSignal }) => ChildProcess;

type Settings = { cwd: string; env: Record<string, string | undefined>; strictMcpConfig: boolean; settingSources: Array<string>; tools: Array<string>; systemPrompt: string; sdkOptions: { persistSession: boolean }; spawnClaudeCodeProcess: Spawn };

type Seen = { settings?: Settings };

const seen = vi.hoisted((): Seen => ({}));
const generate = vi.hoisted(() => vi.fn<(options: { prompt: string; abortSignal: AbortSignal }) => Promise<{ output: { answers: Record<string, never> } }>>());

vi.mock("./vendor.ts", async (original) => ({
  ...(await original<{ z: unknown }>()),
  loadClaudeCode: async () => ({
    createClaudeCode: (options: { defaultSettings: Settings }) => {
      seen.settings = options.defaultSettings;

      return () => "model";
    },
  }),
  loadAi: async () => ({ generateText: generate, Output: { object: (options: unknown) => options } }),
}));

const { generateClaude, haikuSchema, stopHaiku } = await import("./haiku.ts");

const schema = z.object({ answers: z.record(z.string(), z.record(z.string(), z.json())) });
const noAnswers = { output: { answers: {} } };

describe("generateClaude", () => {
  it("runs the provider isolated: no MCP servers, the calibration as system prompt, a private directory removed afterwards", async () => {
    generate.mockResolvedValueOnce(noAnswers);

    const controller = new AbortController();

    expect(await generateClaude("prompt", schema, 1000, controller.signal)).toEqual({ answers: {} });

    expect(seen.settings).toMatchObject({ strictMcpConfig: true, settingSources: [], tools: [] });
    expect(seen.settings?.systemPrompt).toContain("You stand in for a text classifier");
    expect(generate.mock.calls[0]?.[0]).not.toHaveProperty("system");
    expect(generate.mock.calls[0]?.[0]).toMatchObject({ prompt: "prompt", abortSignal: controller.signal });
    expect(existsSync(seen.settings?.cwd ?? "")).toBe(false);
  });

  it("starts the child with the recursion guard, without CLAUDECODE and without a persisted session", async () => {
    generate.mockResolvedValueOnce(noAnswers);

    await generateClaude("prompt", schema, 1000, new AbortController().signal);

    expect(seen.settings?.env).toEqual({ CLAUDECODE: undefined, JEV_API_HAIKU_CHILD: "1" });
    expect(Object.hasOwn(seen.settings?.env ?? {}, "CLAUDECODE")).toBe(true);
    expect(seen.settings?.sdkOptions).toEqual({ persistSession: false });
  });

  it("ties the spawned child to the SDK's signal: aborting it stops the child", async () => {
    const controller = new AbortController();
    const children: Array<ChildProcess> = [];

    generate.mockImplementationOnce(async () => {
      const spawned = seen.settings?.spawnClaudeCodeProcess({ command: process.execPath, args: ["-e", "setInterval(() => {}, 1000)"], cwd: undefined, env: process.env, signal: controller.signal });

      if (spawned) {
        children.push(spawned);

        spawned.on("error", () => undefined);
      }

      return noAnswers;
    });

    await generateClaude("prompt", schema, 1000, new AbortController().signal);

    const [child] = children;

    if (!child) {
      throw new Error("no child spawned");
    }

    controller.abort();

    await once(child, "exit");

    expect(child.signalCode).toBe("SIGTERM");
  });

  it("removes the directory when the generation fails", async () => {
    generate.mockRejectedValueOnce(new Error("boom"));

    await expect(generateClaude("prompt", schema, 1000, new AbortController().signal)).rejects.toThrow("boom");

    expect(existsSync(seen.settings?.cwd ?? "")).toBe(false);
  });

  it("names the missing claude executable when none is found and the generation fails", async () => {
    vi.stubEnv("PATH", "");

    vi.stubEnv("CLAUDE_CODE_EXECPATH", "");

    try {
      generate.mockRejectedValueOnce(new Error("Native CLI binary for linux-x64 not found"));

      await expect(generateClaude("prompt", schema, 1000, new AbortController().signal)).rejects.toThrow("claude CLI not found on PATH or CLAUDE_CODE_EXECPATH (Native CLI binary");
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("does not blame a missing claude executable for an unrelated failure", async () => {
    vi.stubEnv("PATH", "");

    vi.stubEnv("CLAUDE_CODE_EXECPATH", "");

    try {
      generate.mockRejectedValueOnce(new Error("Not logged in"));

      await expect(generateClaude("prompt", schema, 1000, new AbortController().signal)).rejects.toThrow(/^Not logged in$/);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("drains the child's stderr, so a chatty child cannot block on a full pipe", async () => {
    const children: Array<ChildProcess> = [];

    generate.mockImplementationOnce(async () => {
      const spawned = seen.settings?.spawnClaudeCodeProcess({ command: process.execPath, args: ["-e", "process.stderr.write('x'.repeat(1_000_000))"], cwd: undefined, env: process.env, signal: new AbortController().signal });

      if (spawned) {
        children.push(spawned);
      }

      return noAnswers;
    });

    await generateClaude("prompt", schema, 1000, new AbortController().signal);

    const [child] = children;

    if (!child) {
      throw new Error("no child spawned");
    }

    if (child.exitCode === null) {
      await once(child, "exit");
    }

    expect(child.exitCode).toBe(0);
  });

  it("stopHaiku kills a live child that the provider spawned", async () => {
    const children: Array<ChildProcess> = [];

    generate.mockImplementationOnce(async () => {
      const spawned = seen.settings?.spawnClaudeCodeProcess({ command: process.execPath, args: ["-e", "setInterval(() => {}, 1000)"], cwd: undefined, env: process.env, signal: new AbortController().signal });

      if (spawned) {
        children.push(spawned);
      }

      stopHaiku();

      return noAnswers;
    });

    await generateClaude("prompt", schema, 1000, new AbortController().signal);

    const [child] = children;

    if (!child) {
      throw new Error("no child spawned");
    }

    await once(child, "exit");

    expect(child.signalCode).toBe("SIGKILL");
  });
});

const choiceOf = (letter: string) => [{ type: "choice" as const, instructions: "pick", criteria: Object.fromEntries(Array.from({ length: 255 }, (_, i) => [`o${i}-${letter.repeat(60)}`, "d"])) }];

describe("haikuSchema size", () => {
  it("falls back to a generic schema over 100000 bytes of JSON schema, which still takes any answers record", () => {
    const options = Object.fromEntries(Array.from({ length: 255 }, (_, i) => [`option-${i}-${"x".repeat(60)}`, "d"]));
    const questions = Array.from({ length: 40 }, () => ({ type: "choice" as const, instructions: "pick", criteria: options }));

    expect(Buffer.byteLength(JSON.stringify(z.toJSONSchema(haikuSchema(questions.slice(0, 1)))), "utf8")).toBeLessThan(100_000);

    expect(haikuSchema(questions).safeParse({ answers: { q0: { type: "choice" } } }).success).toBe(true);
  });

  it("measures the schema in UTF-8 bytes: multibyte option names of the same length as ASCII ones still fall back", () => {
    const ascii = choiceOf("x");
    const cjk = choiceOf("漢");

    expect(haikuSchema(ascii).safeParse({ answers: { q0: { type: "choice" } } }).success).toBe(false);
    expect(haikuSchema(cjk).safeParse({ answers: { q0: { type: "choice" } } }).success).toBe(true);
  });
});
