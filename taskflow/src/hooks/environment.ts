/**
 * Pure rules of taskflow's `get-environment` tool: which optional review helpers a session can use and when its cached
 * answer is stale. No `$` here (the engine rejects the mods API outside `register.ts`); `register.ts` reads the tool
 * list, the settings files, the CodeRabbit CLI, `graphmind which` and the transcript and passes the values in.
 *
 * @packageDocumentation
 */

import type { SessionMessage } from "./types.js";

/** Which optional helpers the session can use; the result of `get-environment`, in this key order. */
export type Environment = {
  /** jev-api's `request` tool is in the tool list. */
  jevApi: boolean;
  /** graphmind's search tool is listed and `graphmind which` exits 0 in the session cwd. */
  graphmind: boolean;
  /** The ponytail plugin (its `ponytail-review` skill) is enabled in the settings. */
  ponytail: boolean;
  /** The CodeRabbit CLI is installed and authenticated, and does not report its review allowance as used up. */
  coderabbit: boolean;
  /** The chisle plugin (its `chisle-review` skill) is enabled in the settings. */
  chisle: boolean;
  /** An advisor model is set (`advisorModel`) in the settings, so the model-side `advisor` tool is expected. */
  advisor: boolean;
};

/** The tool names whose presence in the tool list sets a flag (the names the existing probes use). */
export const TOOL_NAMES = { jevApi: "mcp__jev-api__request", graphmind: "mcp__graphmind__gm_search" } as const;

/**
 * The flags the tool list decides.
 *
 * @param names - The full names of every listed tool.
 * @returns `jevApi` and `graphmind`, each true when its exact tool name is listed.
 */
export function listedTools(names: Array<string>): Pick<Environment, "jevApi" | "graphmind"> {
  const listed = new Set(names);

  return { jevApi: listed.has(TOOL_NAMES.jevApi), graphmind: listed.has(TOOL_NAMES.graphmind) };
}

/**
 * Whether a plugin is enabled: the first settings text (most specific first) that parses and has a `<plugin>@*` key
 * under `enabledPlugins` decides, and any such entry that is `true` enables. Missing or malformed texts are skipped; no
 * entry anywhere means disabled. Same rule as universal-format's dprint check.
 *
 * @param settingsTexts - The settings files' texts, most specific first; `undefined` for a missing file.
 * @param plugin - The plugin name.
 * @returns True when enabled.
 */
export function pluginEnabled(settingsTexts: Array<string | undefined>, plugin: string): boolean {
  for (const text of settingsTexts) {
    if (text === undefined) {
      continue;
    }

    let enabled: unknown;

    try {
      enabled = (JSON.parse(text) as { enabledPlugins?: unknown } | null)?.enabledPlugins;
    } catch {
      continue; // malformed: next scope
    }

    if (typeof enabled !== "object" || enabled === null) {
      continue;
    }

    const entries = Object.entries(enabled).filter(([k]) => k.startsWith(`${plugin}@`));

    if (entries.length > 0) {
      return entries.some(([, v]) => v === true);
    }
  }

  return false;
}

/**
 * Whether an advisor model is configured: the first settings text (most specific first) that parses and has a
 * non-empty string `advisorModel` enables. `$.tool.list()` never lists the model-side `advisor` tool, so the setting
 * stands in; a wrong `true` is harmless because decide falls back to the decider agent when the advisor call fails.
 *
 * @param settingsTexts - The settings files' texts, most specific first; `undefined` for a missing file.
 * @returns True when an advisor model is set.
 */
export function advisorConfigured(settingsTexts: Array<string | undefined>): boolean {
  for (const text of settingsTexts) {
    if (text === undefined) {
      continue;
    }

    try {
      const model = (JSON.parse(text) as { advisorModel?: unknown } | null)?.advisorModel;

      if (typeof model === "string" && model !== "") {
        return true;
      }
    } catch {
      continue; // malformed: next scope
    }
  }

  return false;
}

/**
 * The paths where a binary may be, in lookup order: each `PATH` directory, then `<home>/.local/bin`.
 *
 * @param name - The binary name.
 * @param pathVar - The `PATH` value, `undefined` when unset.
 * @param home - The home directory, `undefined` when unknown.
 * @returns `<dir>/<name>` per directory, empty directories skipped, duplicates dropped.
 */
export function binaryCandidates(name: string, pathVar: string | undefined, home: string | undefined): Array<string> {
  const dirs = (pathVar ?? "").split(":").filter((d) => d !== "");

  if (home) {
    dirs.push(`${home}/.local/bin`);
  }

  return [...new Set(dirs.map((d) => `${d.replace(/\/+$/, "")}/${name}`))];
}

/** The start of the user row Claude Code writes after a compaction (`/compact` and auto-compact; live 2.1.325). */
export const COMPACTION_PREFIX = "This session is being continued from a previous conversation that ran out of context.";

/**
 * The compaction mark of the main transcript: how many compaction summaries it holds and the text of the last one. A
 * manual compaction adds a summary row (the count grows, earlier rows stay); an auto-compaction restarts the rows at a
 * new summary (the text changes). Either way the mark changes.
 *
 * @param rows - The main conversation's rows as `$.session.messages({})` answers them.
 * @returns `<count>:<text of the last summary>`; `"0:"` when there is none. Only user rows whose text starts with
 * {@link COMPACTION_PREFIX} count.
 */
export function compactionMark(rows: ReadonlyArray<SessionMessage>): string {
  let count = 0;
  let last = "";

  for (const r of rows) {
    // The engine's rows are not validated at runtime: a row without a string text is skipped.
    const text: unknown = r.text;

    if (r.role !== "user" || typeof text !== "string" || !text.startsWith(COMPACTION_PREFIX)) {
      continue;
    }

    count++;

    last = text;
  }

  return `${count}:${last}`;
}

/**
 * Whether a value is a plain object.
 *
 * @param v - The value.
 * @returns True for a non-null, non-array object.
 */
function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * The JSON values of a CLI output: the whole text as one value, else every line that parses (NDJSON).
 *
 * @param stdout - The output.
 * @returns The parsed values; empty when nothing parses.
 */
function jsonValues(stdout: string): Array<unknown> {
  try {
    return [JSON.parse(stdout.trim())];
  } catch {
    const out: Array<unknown> = [];

    for (const line of stdout.split("\n")) {
      const t = line.trim();

      if (t === "") {
        continue;
      }

      try {
        out.push(JSON.parse(t));
      } catch {
        // not JSON: skip the line
      }
    }

    return out;
  }
}

/**
 * Whether `coderabbit auth status --agent` reports an authenticated CLI: an object (or an NDJSON line) with
 * `authenticated === true`, the field CodeRabbit's code-review skill documents.
 *
 * @param stdout - The command's output.
 * @returns True only for that field set to `true`.
 */
export function coderabbitAuthenticated(stdout: string): boolean {
  return jsonValues(stdout).some((v) => isRecord(v) && v["authenticated"] === true);
}

/** A remaining review count's key. */
const REMAINING_KEY = /remaining|left|available/i;
/** A used review count's key. */
const USED_KEY = /used/i;
/** A review limit's key. */
const LIMIT_KEY = /limit|cap|max|quota|total|allowance/i;

/**
 * Whether a key belongs to the review allowance: inside an object reached through a review key, or naming reviews
 * itself, and never a credit key (credits are never spent).
 *
 * @param key - The key.
 * @param scope - Whether an enclosing key mentioned reviews.
 * @returns True when it counts.
 */
function reviewKey(key: string, scope: boolean): boolean {
  return (scope || /review/i.test(key)) && !/credit/i.test(key);
}

/**
 * Whether a parsed usage value shows the review allowance used up: a remaining count <= 0, or used >= a limit above 0.
 *
 * @param value - The parsed value.
 * @param scope - Whether an enclosing key mentioned reviews.
 * @returns True when nothing is left.
 */
function exhausted(value: unknown, scope: boolean): boolean {
  if (Array.isArray(value)) {
    return value.some((v) => exhausted(v, scope));
  }

  if (!isRecord(value)) {
    return false;
  }

  const counts = Object.entries(value).filter((e): e is [string, number] => typeof e[1] === "number" && reviewKey(e[0], scope));

  if (counts.some(([k, n]) => REMAINING_KEY.test(k) && n <= 0)) {
    return true;
  }

  const used = counts.find(([k]) => USED_KEY.test(k));
  const limit = counts.find(([k, n]) => LIMIT_KEY.test(k) && !USED_KEY.test(k) && n > 0);

  if (used !== undefined && limit !== undefined && used[1] >= limit[1]) {
    return true;
  }

  return Object.entries(value).some(([k, v]) => exhausted(v, reviewKey(k, scope)));
}

/**
 * Whether `coderabbit usage --agent` leaves review allowance: false exactly when its allowance field shows nothing
 * left. A missing field or output that does not parse means unknown, which counts as available (CodeRabbit's docs:
 * missing credit/cap fields mean unknown, not zero).
 *
 * @param stdout - The command's output.
 * @returns False only for a used-up allowance.
 */
// shortcut: unknown allowance counts as available; the review job reports a refusal as skipped
export function coderabbitAllowanceLeft(stdout: string): boolean {
  return !jsonValues(stdout).some((v) => exhausted(v, false));
}
