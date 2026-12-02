// The fake environment of graphmind-helper's tests, bound to the source src/hooks/register.ts on claude-engine-vitest:
// stubs answer the engine calls (tool list and calls, process.run, fs, env, cwd, toast); prompt.submit and tool.call end
// in recording stubs, so the tests read the context the mod added (.claude/rules/hook-tests.md).
import { mock } from "claude-code/testing";
import type { TestApi } from "claude-code/testing";
import { BIN, envValue, mcpText, OWN, processOut } from "./world.js";

/** The test's `on`, taken from the kit's own types. */
export type On = Parameters<typeof mock.clock>[0];

export { BIN, OWN };

/** The kit's mock helpers. */
export type MockKit = typeof mock;

/** The session's working directory. */
export const CWD = "/proj";
/** The default user settings path. */
export const SETTINGS = "/home/u/.claude/settings.json";
/** A `graphmind setup` server's tools. */
export const SETUP = ["status", "map", "memory_list", "search"].map((t) => ({ name: `mcp__graphmind__gm_${t}`, description: "", mcp: true }));

/**
 * A tool.call answer both runners accept: `claude plugin test` wants `{ result }`, the vitest plugin 0.10.0 wants `{ value }`.
 *
 * @param r - The tool result.
 * @returns The result under both keys.
 */
export function both<T extends object>(r: T) {
  return { ...r, value: r };
}

/**
 * Stubs every engine call of the module with the fake world; see {@link setupWith}.
 *
 * @param on - The test's `on`.
 * @param w - The fake world.
 * @returns What the module did.
 */
export function setup(on: On, w?: World) {
  return setupWith(mock, on, w);
}

/** The test's `$`, taken from the kit's own types. */
export type Runner = TestApi;

/** What the fake world looks like. */
export type World = {
  /** Tools `$.tool.list()` reports. */
  tools?: { name: string; description: string; mcp: boolean }[];
  /** Paths `fs.exists` reports (`fs.stat`: as files). */
  files?: string[];
  /** Paths `fs.stat` reports as directories. */
  dirs?: string[];
  /** Contents of settings.json when it exists. */
  settings?: string;
  /** Path of that settings.json (default: `~/.claude/settings.json`). */
  settingsPath?: string;
  /** Value of `CLAUDE_CONFIG_DIR` (default: unset). */
  configDir?: string;
  /** Value of `PATH` (default: `/usr/bin`). */
  path?: string;
  /** Value of `HOME` (default: `/home/u`). */
  home?: string;
  /** `gm_status` fails (project not registered). */
  unregistered?: boolean;
  /** `gm_status` answers a result without any text part. */
  emptyStatus?: boolean;
  /** Output of `graphmind memory search`. */
  search?: string;
  /** Text of `gm_memory_list`. */
  recent?: string;
  /** Output of `graphmind memory list --priority`. */
  priority?: string;
  /** Text of `gm_map`. */
  map?: string;
  /** `session.compact` answers a skip instead of messages. */
  compactSkip?: boolean;
};

/**
 * Stubs every engine call of the module. One `setup` per test: `on()` after the test's first `$` call throws.
 *
 * @param mock - The kit's mock helpers.
 * @param on - The test's `on`.
 * @param w - The fake world.
 * @returns What the module did: prompts it passed on, toasts, MCP calls, CLI runs, and the fake clock.
 */
function setupWith(mock: MockKit, on: On, w: World = {}) {
  const prompts: { context?: readonly string[] }[] = [];
  const toasts: string[] = [];
  const calls: { tool: string; [k: string]: unknown }[] = [];
  const runs: string[][] = [];
  const clock = mock.clock(on);
  const files = w.files ?? [BIN];
  const settings = w.settingsPath ?? SETTINGS;
  on("env.get", (_$, e) => ({ value: envValue(String(e.name), w) }));
  on("session.cwd", () => ({ value: CWD }));
  on("fs.exists", (_$, e) => ({ value: files.includes(String(e.path)) || w.dirs?.includes(String(e.path)) || (w.settings !== undefined && e.path === settings) }));
  on("fs.stat", (_$, e) => (files.includes(String(e.path)) ? { value: { kind: "file", size: 1, mtimeMs: 0 } } : w.dirs?.includes(String(e.path)) ? { value: { kind: "dir", size: 0, mtimeMs: 0 } } : { deny: "ENOENT" }));
  on("fs.read", (_$, e) => (e.path === settings && w.settings !== undefined ? { value: w.settings } : { deny: "ENOENT" }));
  on("tool.list", () => ({ value: w.tools ?? OWN }));
  on("process.run", (_$, e) => {
    const argv = [...(e.argv as string[])];
    runs.push(argv);
    return { value: { exitCode: 0, stdout: processOut(argv, w), stderr: "" } };
  });
  on("ui.toast", (_$, e) => {
    toasts.push(String(e.text));
    return { value: undefined };
  });
  on("session.start", async () => ({ cwd: CWD }));
  on("session.end", async () => ({ sessionId: "s" }));
  on("session.compact", async () => (w.compactSkip ? { skip: "not now" } : { messages: [{ role: "user", text: "summary", toolUses: [] }] }));
  on("prompt.submit", (_$, e) => {
    prompts.push({ context: e.context as readonly string[] | undefined });
    return { text: String(e.text) };
  });
  on("tool.call", (_$, e, next) => {
    const tool = String(e.tool);
    if (!tool.startsWith("mcp__")) return both({ result: "tool output" });
    calls.push({ ...e, tool });
    if (tool.endsWith("__gm_status") && w.unregistered) return { deny: "Project is not registered" };
    if (tool.endsWith("__gm_status") && w.emptyStatus) return both({ result: [], text: "" });
    const text = mcpText(tool, w);
    // The shape of a real MCP tool result (live, Claude Code 2.1.325): text parts under `result` and the joined text.
    return tool.includes("graphmind") ? both({ result: [{ type: "text", text }], text }) : next(e);
  });
  return { prompts, toasts, calls, runs, clock };
}

/**
 * Fires a tool call through the module.
 *
 * @param $ - The test's `$`.
 * @param input - The tool call event.
 * @returns The result with the context the module added.
 */
export async function toolCall($: Runner, input: Record<string, unknown>) {
  return (await $.tool.call(input)) as { context?: string[] };
}

/**
 * Sends a composer prompt through the module.
 *
 * @param $ - The test's `$`.
 * @param text - The prompt.
 * @param extra - Event fields to override.
 */
export async function prompt($: Runner, text: string, extra: Record<string, unknown> = {}) {
  await $.prompt.submit({ text, origin: { kind: "composer" }, ...extra });
}
