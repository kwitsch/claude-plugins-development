import type { PromptSubmitInput, SessionCompactInput, SessionEndInput, SessionStartInput } from "claude-code";
import { mock } from "claude-code/testing";
import type { Engine } from "claude-code/testing";
import { BIN, envValue, mcpText, OWN, processOut } from "./world.ts";

type On = Parameters<typeof mock.clock>[0];

type MockKit = typeof mock;

/** The session's working directory. */
export const CWD = "/proj";
/** A session start in {@link CWD}. */
export const START: SessionStartInput = { cwd: CWD, surface: "terminal", isInteractive: true };
/** A `/clear`. */
export const CLEAR: SessionEndInput = { reason: "clear", sessionId: "s", resume: { id: "s" } };
/** What a compaction's summary holds. */
export const SUMMARY: SessionCompactInput["messages"] = [{ role: "user", text: "summary", toolUses: [] }];
const SETTINGS = "/home/u/.claude/settings.json";
/** A `graphmind setup` server's tools. */
export const SETUP = ["status", "map", "memory_list", "search"].map((t) => ({ name: `mcp__graphmind__gm_${t}`, description: "", mcp: true }));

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

type Runner = Engine;

type World = {
  /** Tools `$.tool.list()` reports. */
  tools?: Array<{ name: string; description: string; mcp: boolean }>;
  /** Paths `fs.exists` reports (`fs.stat`: as files). */
  files?: Array<string>;
  /** Paths `fs.stat` reports as directories. */
  dirs?: Array<string>;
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
  /** `fs.read` of settings.json is refused although the file exists. */
  unreadableSettings?: boolean;
  /** `env.get` is refused. */
  envRefused?: boolean;
  /** `session.compact` answers a skip instead of messages. */
  compactSkip?: boolean;
};

export type ToolInput = Parameters<Runner["tool"]["call"]>[0];

type PromptExtra = Partial<Omit<PromptSubmitInput, "text">>;

type Call = { tool: string; project?: unknown; query?: unknown; limit?: unknown; code_only?: unknown };

function setupWith(mock: MockKit, on: On, w: World = {}) {
  const prompts: Array<{ context?: ReadonlyArray<string> }> = [];
  const toasts: Array<string> = [];
  const logs: Array<string> = [];
  const calls: Array<Call> = [];
  const runs: Array<Array<string>> = [];
  const clock = mock.clock(on);
  const files = w.files ?? [BIN];
  const settings = w.settingsPath ?? SETTINGS;

  on("env.get", (_$, e) => (w.envRefused ? { deny: "refused" } : { value: envValue(String(e.name), w) }));

  on("session.cwd", () => ({ value: CWD }));

  on("fs.exists", (_$, e) => ({ value: files.includes(String(e.path)) || w.dirs?.includes(String(e.path)) || ((w.settings !== undefined || w.unreadableSettings === true) && e.path === settings) }));

  on("fs.stat", (_$, e) => (files.includes(String(e.path)) ? { value: { kind: "file", size: 1, mtimeMs: 0, isLink: false } } : w.dirs?.includes(String(e.path)) ? { value: { kind: "dir", size: 0, mtimeMs: 0, isLink: false } } : { deny: "ENOENT" }));

  on("fs.read", (_$, e) => (w.unreadableSettings ? { deny: "EACCES" } : e.path === settings && w.settings !== undefined ? { value: w.settings } : { deny: "ENOENT" }));

  on("tool.list", () => ({ value: w.tools ?? OWN }));

  on("process.run", (_$, e) => {
    const argv: Array<string> = Array.isArray(e.argv) ? [...e.argv] : [];

    runs.push(argv);

    return { value: { exitCode: 0, stdout: processOut(argv, w), stderr: "", isStdoutTruncated: false, isStderrTruncated: false } };
  });

  on("ui.log", (_$, e) => {
    logs.push(String(e.text));

    return { value: undefined };
  });

  on("ui.toast", (_$, e) => {
    toasts.push(String(e.text));

    return { value: undefined };
  });

  on("session.start", async () => ({ cwd: CWD }));

  on("session.end", async () => ({ sessionId: "s" }));

  on("session.compact", async () => (w.compactSkip ? { skip: "not now" } : { messages: [{ role: "user", text: "summary", toolUses: [] }] }));

  on("prompt.submit", (_$, e) => {
    prompts.push({ context: Array.isArray(e.context) ? e.context : undefined });

    return { text: String(e.text) };
  });

  on("tool.call", (_$, e, next) => {
    const tool = String(e.tool);

    if (!tool.startsWith("mcp__")) {
      return { result: "tool output" };
    }

    calls.push({
      tool,
      project: "project" in e ? e.project : undefined,
      query: "query" in e ? e.query : undefined,
      limit: "limit" in e ? e.limit : undefined,
      code_only: "code_only" in e ? e.code_only : undefined,
    });

    if (tool.endsWith("__gm_status") && w.unregistered) {
      return { deny: "Project is not registered" };
    }

    if (tool.endsWith("__gm_status") && w.emptyStatus) {
      return { result: [], text: "" };
    }

    const text = mcpText(tool, w);

    return tool.includes("graphmind") ? { result: [{ type: "text", text }], text } : next(e);
  });

  return { prompts, toasts, logs, calls, runs, clock };
}

/**
 * Fires a tool call through the module.
 *
 * @param $ - The test's `$`.
 * @param input - The tool call event.
 * @returns The result with the context the module added.
 */
export async function toolCall($: Runner, input: ToolInput) {
  const result = await $.tool.call(input);

  const out: { context?: ReadonlyArray<string> } = typeof result === "object" && result !== null ? result : {};

  return out;
}

/**
 * Sends a composer prompt through the module.
 *
 * @param $ - The test's `$`.
 * @param text - The prompt.
 * @param extra - Event fields to override.
 */
export async function prompt($: Runner, text: string, extra: PromptExtra = {}) {
  await $.prompt.submit({ text, origin: { kind: "composer" }, wait: true, ...extra });
}
