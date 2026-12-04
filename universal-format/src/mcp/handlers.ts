import { hasClaudeInternal, isExcludedPath, relativeIfContains, walkToRoot } from "@shared/scope.js";
import { spawn } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { clearPrettierConfigCaches, formatInProcess, isPrettierIgnored, PRETTIER_CONFIG_FILENAMES, primePrettierIgnoreCache } from "./prettier.js";
import { EXT_MAP, PRETTIER_LANGS, REGISTRY, selectFormatter } from "./registry.js";
import type { FormatTool } from "./registry.js";

/**
 * Input of `format_pre` as the `input` template of `plugin/hooks/hooks.json` builds it. Trust boundary: every field
 * is checked before use. The substitution is text only, so a boolean arrives as the string `"true"` or `"false"`.
 */
export type FormatPreInput = {
  /** The session's working directory; a hint, never a gate. */
  cwd?: unknown;
  /** The session's scratchpad directory; files inside it are never formatted. An empty or relative value means none. */
  scratchpad_dir?: unknown;
  /** `Write` or `Edit`. */
  tool_name?: unknown;
  /** The tool's input; a field the tool call lacks arrives as an empty string. */
  tool_input?: {
    /** The target file. */
    file_path?: unknown;
    /** Write: the content. */
    content?: unknown;
    /** Edit: the text to replace. */
    old_string?: unknown;
    /** Edit: its replacement. */
    new_string?: unknown;
    /** Edit: replace every occurrence; a boolean or its string form. */
    replace_all?: unknown;
  };
};

/** What `format_pre` answers: `{}` (leave the tool call alone) or the rewritten tool input with a notice for the model. */
export type HookResult = {
  /** Never carries a `permissionDecision`: `allow` would approve every Write/Edit, `defer` would drop the rewrite. */
  hookSpecificOutput?: {
    /** The hook event. */
    hookEventName: "PreToolUse";
    /** The tool input that replaces the model's. */
    updatedInput: { file_path: string; content: string } | { file_path: string; old_string: string; new_string: string; replace_all: boolean };
    /** The notice the model reads. */
    additionalContext: string;
  };
};

const SPAWN_TIMEOUT_MS = 30_000;

const gitRootCache = new Map<string, string>();

function findGitRoot(fileDir: string, home: string) {
  const cached = gitRootCache.get(fileDir);

  if (cached !== undefined) {
    return cached;
  }

  let found = "";

  walkToRoot(fileDir, (dir) => {
    if (home && dir === home) {
      return true;
    }

    if (!existsSync(path.join(dir, ".git"))) {
      return false;
    }

    found = dir;

    return true;
  });

  gitRootCache.set(fileDir, found);

  return found;
}

/** The config file names of dprint, a copy of `CONFIG_NAMES` in `dprint/src/skills/dprint/config-names.ts` (`tests/dprint-gate.test.ts` compares them). */
export const DPRINT_CONFIG_NAMES: ReadonlyArray<string> = ["dprint.json", "dprint.jsonc", ".dprint.json", ".dprint.jsonc", ".config/dprint.json", ".config/dprint.jsonc"];

function hasDprintConfig(cwd: string) {
  let found = false;

  walkToRoot(cwd, (dir) => {
    found = DPRINT_CONFIG_NAMES.some((n) => existsSync(path.join(dir, n)));

    return found || existsSync(path.join(dir, ".git"));
  });

  return found;
}

function isDprintPluginEnabled(cwd: string) {
  const projectDirs = [...new Set([cwd, findGitRoot(cwd, os.homedir()) || cwd])];

  const files = [
    ...projectDirs.flatMap((d) => [path.join(d, ".claude", "settings.local.json"), path.join(d, ".claude", "settings.json")]),
    path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude"), "settings.json"),
  ];

  for (const file of files) {
    try {
      const settings: unknown = JSON.parse(readFileSync(file, "utf8"));
      const enabled = typeof settings === "object" && settings !== null && "enabledPlugins" in settings ? settings.enabledPlugins : undefined;

      if (typeof enabled !== "object" || enabled === null) {
        continue;
      }

      const entries = Object.entries(enabled).filter(([k]) => k.startsWith("dprint@"));

      if (entries.length > 0) {
        return entries.some(([, v]) => v === true);
      }
    } catch {
    }
  }

  return false;
}

function dprintGoverns(cwd: string) {
  try {
    return hasDprintConfig(cwd) && isDprintPluginEnabled(cwd);
  } catch {
    return false;
  }
}

function resolveBaseAndRel(cwd: string, resolved: string) {
  if (cwd) {
    const rel = relativeIfContains(cwd, resolved);

    if (rel !== null) {
      return { base: cwd, rel };
    }
  }

  const fileDir = path.dirname(resolved);
  const base = findGitRoot(fileDir, os.homedir()) || fileDir;

  return { base, rel: path.relative(base, resolved) };
}

/**
 * The directory every project-scoped lookup of a file anchors at (`.prettierignore`, prettier `plugins`, the bound of
 * the config walks, the formatter's cwd): `cwd` when it contains the file, else the file's git root below the home
 * directory, else the file's own directory. Always the file's directory or an ancestor of it.
 *
 * @param cwd - The session's working directory, or `""`.
 * @param resolved - The absolute file path.
 * @returns The base directory.
 */
export function resolveBase(cwd: string, resolved: string) {
  return resolveBaseAndRel(cwd, resolved).base;
}

type Target = {
  cwd: string;
  base: string;
  resolved: string;
  rel: string;
  fp: string;
  dprint: boolean;
};

// oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
function resolveTarget(args: FormatPreInput): Target | null {
  const cwd = typeof args.cwd === "string" && args.cwd ? path.resolve(args.cwd) : "";
  const fp = args.tool_input?.file_path;

  if (typeof fp !== "string" || !fp) {
    return null;
  }

  if (!cwd && !path.isAbsolute(fp)) {
    return null;
  }

  const resolved = path.resolve(cwd, fp);
  const sp = args.scratchpad_dir;

  if (typeof sp === "string" && path.isAbsolute(sp) && relativeIfContains(path.resolve(sp), resolved) !== null) {
    return null;
  }

  const { base, rel } = resolveBaseAndRel(cwd, resolved);

  if (isExcludedPath(rel)) {
    return null;
  }

  if (base !== cwd && hasClaudeInternal(resolved.split(path.sep))) {
    return null;
  }

  return { cwd, base, resolved, rel, fp, dprint: base === cwd && dprintGoverns(cwd) };
}

/**
 * Applies an Edit in memory, with the Edit tool's contract.
 *
 * @param current - The file content.
 * @param oldStr - The text to replace; an empty one is rejected (it would match everywhere).
 * @param newStr - Its replacement.
 * @param replaceAll - Replace every occurrence instead of requiring exactly one.
 * @returns The edited content, or null when `oldStr` is empty, absent or (without `replaceAll`) not unique.
 */
export function applyEdit(current: string, oldStr: string, newStr: string, replaceAll: boolean) {
  if (oldStr === "") {
    return null;
  }

  if (replaceAll) {
    return current.includes(oldStr) ? current.split(oldStr).join(newStr) : null;
  }

  const idx = current.indexOf(oldStr);

  if (idx === -1 || current.indexOf(oldStr, idx + oldStr.length) !== -1) {
    return null;
  }

  return current.slice(0, idx) + newStr + current.slice(idx + oldStr.length);
}

const lineStart = (s: string, i: number) => (i <= 0 ? 0 : s.lastIndexOf("\n", i - 1) + 1);

const lineEnd = (s: string, i: number) => {
  const nl = s.indexOf("\n", i);

  return nl === -1 ? s.length : nl + 1;
};

const MAX_WIDENINGS = 32;

/**
 * Shrinks the swap of a whole file to the smallest run of whole lines that differs. The run is widened line by line,
 * upward first, until {@link applyEdit} reproduces `formatted` from it (an empty or non-unique `old_string` never
 * does); past {@link MAX_WIDENINGS} the whole file is swapped.
 *
 * @param current - The file before the edit.
 * @param formatted - The edited and formatted file.
 * @returns The Edit strings, or null when the two texts are equal.
 */
export function shrinkSwap(current: string, formatted: string) {
  if (current === formatted) {
    return null;
  }

  const max = Math.min(current.length, formatted.length);
  let prefix = 0;

  while (prefix < max && current.charCodeAt(prefix) === formatted.charCodeAt(prefix)) {
    prefix++;
  }

  let suffix = 0;

  while (suffix < max - prefix && current.charCodeAt(current.length - 1 - suffix) === formatted.charCodeAt(formatted.length - 1 - suffix)) {
    suffix++;
  }

  let start = lineStart(current, prefix);
  let end = lineEnd(current, Math.max(prefix, current.length - suffix - 1));

  for (let i = 0; i < MAX_WIDENINGS && (start > 0 || end < current.length); i++) {
    const swap = { old_string: current.slice(start, end), new_string: formatted.slice(start, formatted.length - (current.length - end)) };

    if (applyEdit(current, swap.old_string, swap.new_string, false) === formatted) {
      return swap;
    }

    if (start > 0) {
      start = lineStart(current, start - 1);
    } else {
      end = lineEnd(current, end);
    }
  }

  return { old_string: current, new_string: formatted };
}

/** The one ignore file; a landed write re-reads this server's ignore state of its base. */
export const PRETTIER_IGNORE_BASENAMES: Set<string> = new Set([".prettierignore"]);

/** Base names whose write changes what prettier resolves: its config files, the two package manifests, `.editorconfig` and the ignore file. */
export const CACHE_INVALIDATING_BASENAMES: Set<string> = new Set([...PRETTIER_CONFIG_FILENAMES, "package.json", "package.yaml", ".editorconfig", ...PRETTIER_IGNORE_BASENAMES]);

function fileStamp(file: string) {
  try {
    const s = statSync(file);

    return `${s.ino}:${s.size}:${s.mtimeMs}`;
  } catch {
    return "";
  }
}

const pendingRefreshes = new Map<string, string>();

function refreshLandedConfigWrites() {
  for (const [file, stamp] of pendingRefreshes) {
    if (fileStamp(file) === stamp) {
      continue;
    }

    pendingRefreshes.delete(file);

    clearPrettierConfigCaches();

    if (PRETTIER_IGNORE_BASENAMES.has(path.basename(file))) {
      primePrettierIgnoreCache(path.dirname(file));
    }
  }
}

// oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
function runStdinFormatter(tool: FormatTool, argv: Array<string>, cwd: string, src: string, signal?: AbortSignal): Promise<string | null> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve(null);

      return;
    }

    let out = "";

    const finish = (value: string | null) => {
      clearTimeout(timer);

      resolve(value);
    };

    const child = spawn(tool.name, argv, { cwd, stdio: ["pipe", "pipe", "ignore"], signal, killSignal: "SIGKILL" });

    const timer = setTimeout(() => {
      child.kill("SIGKILL");

      finish(null);
    }, SPAWN_TIMEOUT_MS);

    child.on("error", () => finish(null));

    child.stdout.setEncoding("utf8");

    child.stdout.on("data", (chunk: string) => (out += chunk));

    child.on("close", (code) => finish((tool.okExit ?? [0]).includes(code ?? -1) && out.length > 0 ? out : null));

    child.stdin.on("error", () => {});

    child.stdin.end(src);
  });
}

async function formatContent(src: string, resolved: string, base: string, lang: string, signal?: AbortSignal) {
  if (PRETTIER_LANGS.has(lang)) {
    return { formatted: await formatInProcess(src, resolved, base, lang), tool: "prettier" };
  }

  if (!Object.hasOwn(REGISTRY, lang)) {
    return null;
  }

  const selection = selectFormatter(REGISTRY[lang].chain, resolved, base);

  if (!selection) {
    return null;
  }

  let cwd = base;

  walkToRoot(selection.tool.spawnCwd === "fileDir" ? path.dirname(resolved) : base, (dir) => {
    if (!existsSync(dir)) {
      return false;
    }

    cwd = dir;

    return true;
  });

  const formatted = await runStdinFormatter(selection.tool, selection.argv, cwd, src, signal);

  return formatted === null ? null : { formatted, tool: selection.tool.name };
}

/**
 * PreToolUse `Write|Edit`: formats the content before the write and hands it back as `updatedInput`. A Write gets its
 * formatted content. An Edit is applied in memory, the whole file formatted, and the Edit tool gets the changed run of
 * whole lines (a format that only undoes the edit becomes a no-op Edit).
 *
 * @param args - The hook input.
 * @param signal - Aborts when the client cancelled the call.
 * @returns The hook output; `{}` on every guard failure and error.
 */
// oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
export async function formatPre(args: FormatPreInput, signal?: AbortSignal): Promise<HookResult> {
  try {
    refreshLandedConfigWrites();

    const target = resolveTarget(args);

    if (!target) {
      return {};
    }

    const { cwd, base, resolved, rel, fp } = target;

    if (CACHE_INVALIDATING_BASENAMES.has(path.basename(resolved))) {
      pendingRefreshes.set(resolved, fileStamp(resolved));
    }

    if (target.dprint) {
      return {};
    }

    const ext = path.extname(resolved).toLowerCase();

    if (!Object.hasOwn(EXT_MAP, ext)) {
      return {};
    }

    const lang = EXT_MAP[ext];

    if (PRETTIER_LANGS.has(lang) && (await isPrettierIgnored(resolved, base))) {
      return {};
    }

    const display = base === cwd ? rel : resolved;
    const noticeFor = (tool: string) => `universal-format: ${tool} reformatted ${display}; re-read it before further string-based edits. This reformat is intentional and exempt from "surgical/minimal-diff" change-scope rules — do not revert or redo it by hand to shrink the diff.`;
    const input = args.tool_input ?? {};

    if (args.tool_name === "Write") {
      const content = input.content;

      if (typeof content !== "string") {
        return {};
      }

      const result = await formatContent(content, resolved, base, lang, signal);

      if (result === null || result.formatted === content) {
        return {};
      }

      return { hookSpecificOutput: { hookEventName: "PreToolUse", updatedInput: { file_path: fp, content: result.formatted }, additionalContext: noticeFor(result.tool) } };
    }

    if (args.tool_name === "Edit") {
      if (!existsSync(resolved)) {
        return {};
      }

      const raw = readFileSync(resolved, "utf8");
      const crlf = raw.includes("\r\n");
      const toLf = (s: string) => (crlf ? s.replaceAll("\r\n", "\n") : s);
      const current = toLf(raw);
      const oldStr = input.old_string;
      const newStr = input.new_string;

      if (typeof oldStr !== "string" || typeof newStr !== "string") {
        return {};
      }

      const replaceAll = input.replace_all === true || input.replace_all === "true";
      const merged = applyEdit(current, oldStr, newStr, replaceAll);

      if (merged === null) {
        return {};
      }

      const result = await formatContent(merged, resolved, base, lang, signal);

      if (result === null) {
        return {};
      }

      const formatted = toLf(result.formatted);

      if (formatted === merged) {
        return {};
      }

      const swap = shrinkSwap(current, formatted);

      if (swap === null) {
        return {
          hookSpecificOutput: {
            hookEventName: "PreToolUse",
            updatedInput: { file_path: fp, old_string: oldStr, new_string: oldStr, replace_all: replaceAll },
            additionalContext: `universal-format: ${result.tool} formats this edit straight back to the current content of ${display}, so there is nothing to change. The Edit tool will refuse it with "No changes to make: old_string and new_string are exactly the same" - that is expected, not a fault: the file is unchanged and already formatted. Do not retry this edit.`,
          },
        };
      }

      return { hookSpecificOutput: { hookEventName: "PreToolUse", updatedInput: { file_path: fp, ...swap, replace_all: false }, additionalContext: noticeFor(result.tool) } };
    }

    return {};
  } catch {
    return {};
  }
}
