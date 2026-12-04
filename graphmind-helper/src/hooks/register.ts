import { entryId, fit, listing } from "./memory.js";
import type { Block } from "./memory.js";
import { shouldNudge } from "./nudge.js";
import type { SearchCall } from "./nudge.js";
import { isCodePrompt, isRecallable, NUDGE, searchTerms } from "./terms.js";
import { binaryPaths, resolveTools, SETUP_SCRIPTS } from "./tools.js";
import type { GmTools } from "./tools.js";

/** One entry of `$.tool.list()`. */
type ToolInfo = {
  /** The tool's full name. */
  name: string;
};

/** A `tool.call` result. */
type ToolResult = {
  /** Why the call was denied. */
  deny?: unknown;
  /** Whether the tool reported an error. */
  isError?: boolean;
  /** The result: a string or MCP text parts. */
  result?: unknown;
  /** The joined text of an MCP result. */
  text?: unknown;
  /** Context for the model added by a hook. */
  context?: unknown;
};

/** The part of the engine interface `$` this module uses. */
type Engine = {
  /** Time. */
  clock: { now(): Promise<number> };
  /** Environment of the Claude Code process. */
  env: { get(name: string): Promise<string | undefined> };
  /** The session's directory. */
  session: { cwd(): Promise<string> };
  /** Filesystem reads. */
  fs: { exists(path: string): Promise<boolean>; read(path: string): Promise<string>; stat(path: string): Promise<{ kind: "file" | "dir" | "other" }> };
  /** Tools: the listed ones and calling one (the graphmind MCP tools). */
  tool: {
    list(): Promise<Array<ToolInfo>>;
    /** Runs a tool through every hook but the calling one; resolves its result or `{ deny }`. */
    call(input: { tool: string } & Record<string, string | number | boolean>): Promise<ToolResult>;
  };
  /** Child processes. */
  process: { run(argv: Array<string>, init?: { cwd?: string; timeoutMs?: number }): Promise<{ exitCode: number; stdout: string; stderr: string }> };
  /** User interface. */
  ui: { toast(text: string, options?: { timeoutMs?: number }): void };
};

/** Continues the hook chain with an event. */
type Next<E, R> = ((e: E) => Promise<R>) & {
  /** Aborts when the dispatch is abandoned (interrupt, a hook above settled first, budget). */
  signal?: AbortSignal;
};

/** A function hook taking event `E` and resolving `R`. */
type Hook<E, R> = ($: Engine, e: E, next: Next<E, R>) => Promise<R>;

/** A `prompt.submit` event. */
type PromptEvent = {
  /** Set for a slash command. */
  command?: unknown;
  /** Set for a meta prompt. */
  isMeta?: boolean;
  /** The prompt text. */
  text: string;
  /** Context entries already attached. */
  context?: ReadonlyArray<string>;
  /** Who submitted the prompt. */
  origin?: { kind?: string };
};

/** A `tool.call` event; the tool's input fields sit on the event itself. */
type ToolCall = SearchCall;

/** A `session.compact` event (only the fields read here). */
type CompactEvent = {
  /** Who compacts: `manual`, `auto`, `plugin` or `precompute` (installs nothing). */
  trigger: string;
  /** Set for a subagent's or fork's own transcript; absent for the main conversation. */
  agentId?: string;
};

/** The `on` the engine passes to `register`, one overload per hooked event. */
type On = {
  (event: "session.start" | "session.end", hook: Hook<unknown, unknown>): void;
  (event: "session.compact", hook: Hook<CompactEvent, unknown>): void;
  (event: "prompt.submit", hook: Hook<PromptEvent, unknown>): void;
  (event: "tool.call", hook: Hook<ToolCall, ToolResult>): void;
};

const TOAST_MS = 15_000;
const TOOLS_TTL_MS = 30_000;
const NEGATIVE_TTL_MS = 30_000;
const SEARCH_TTL_MS = 180_000;
const RUN_MS = 10_000;
const CHECKPOINT_EVERY = 10;
const AUTO_MEMORY = "Auto-memory is ON: save decisions/patterns/conventions via gm_memory_add. Use --priority for always-injected facts. Recall via gm_memory_search.";

type State = {
  bin?: string;
  binMissAt?: number;
  tools?: { at: number; tools: GmTools };
  toolsMissAt?: number;
  ready: Map<string, { status?: string; at: number }>;
  wired?: boolean;
  briefed: boolean;
  nudged: boolean;
  turns: number;
  shown: Set<string>;
  searched: Map<string, number>;
};

let state: State = fresh();

// oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
function fresh(): State {
  return { ready: new Map(), briefed: false, nudged: false, turns: 0, shown: new Set(), searched: new Map() };
}

function textOf(r: ToolResult) {
  if (r.deny !== undefined || r.isError === true) {
    return undefined;
  }

  if (typeof r.text === "string" && r.text !== "") {
    return r.text;
  }

  if (typeof r.result === "string") {
    return r.result || undefined;
  }

  if (!Array.isArray(r.result)) {
    return undefined;
  }

  const parts = r.result.map((p: unknown) => (typeof p === "object" && p !== null && "text" in p && typeof p.text === "string" ? p.text : "")).filter((t) => t !== "");

  return parts.length ? parts.join("\n") : undefined;
}

async function callText($: Engine, tool: string, cwd: string, input: Record<string, string | number | boolean> = {}) {
  return textOf(await $.tool.call({ tool, project: cwd, ...input }).catch(() => ({ deny: "failed" })));
}

async function graphmindBin($: Engine, now: number) {
  if (state.bin) {
    return state.bin;
  }

  if (state.binMissAt !== undefined && now - state.binMissAt < NEGATIVE_TTL_MS) {
    return undefined;
  }

  const [home, pathVar] = await Promise.all([$.env.get("HOME"), $.env.get("PATH")]);

  const candidates = binaryPaths(pathVar, home);

  const found = await Promise.all(candidates.map((p) => $.fs.stat(p).then((s) => s.kind !== "dir", () => false)));

  state.bin = candidates.find((_, i) => found[i]);
  state.binMissAt = state.bin ? undefined : now;

  return state.bin;
}

async function cli($: Engine, bin: string, args: Array<string>, cwd: string) {
  try {
    const r = await $.process.run([bin, ...args], { cwd, timeoutMs: RUN_MS });

    return r.exitCode === 0 ? r.stdout : "";
  } catch {
    return "";
  }
}

async function setupWired($: Engine) {
  if (state.wired !== undefined) {
    return state.wired;
  }

  let wired = false;

  try {
    const [home, configDir] = await Promise.all([$.env.get("HOME"), $.env.get("CLAUDE_CONFIG_DIR")]);

    const dir = configDir || (home ? `${home}/.claude` : "");
    const file = dir ? `${dir}/settings.json` : "";

    if (file && await $.fs.exists(file)) {
      const text = await $.fs.read(file);

      wired = SETUP_SCRIPTS.some((s) => text.includes(s));
    }
  } catch {}

  state.wired = wired;

  return wired;
}

async function graphmindTools($: Engine, now: number) {
  if (state.tools && now - state.tools.at < TOOLS_TTL_MS) {
    return state.tools.tools;
  }

  if (state.toolsMissAt !== undefined && now - state.toolsMissAt < NEGATIVE_TTL_MS) {
    return undefined;
  }

  const tools = resolveTools(await $.tool.list().catch(() => []));

  state.tools = tools ? { at: now, tools } : undefined;
  state.toolsMissAt = tools ? undefined : now;

  return tools;
}

type Usable = {
  bin: string;
  tools: GmTools;
  cwd: string;
  now: number;
  status: string;
};

// oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
async function usable($: Engine): Promise<Usable | undefined> {
  if (await setupWired($)) {
    return undefined;
  }

  const now = await $.clock.now();

  const [bin, tools, cwd] = await Promise.all([graphmindBin($, now), graphmindTools($, now), $.session.cwd()]);

  if (!bin || !tools) {
    return undefined;
  }

  const known = state.ready.get(cwd);
  let status: string | undefined;

  if (known && (known.status !== undefined || now - known.at < NEGATIVE_TTL_MS)) {
    status = known.status;
  } else {
    status = await callText($, tools.status, cwd);

    if (state.ready.size > 20) {
      state.ready.clear();
    }

    state.ready.set(cwd, { status, at: now });
  }

  return status === undefined ? undefined : { bin, tools, cwd, now, status };
}

async function recallFor($: Engine, prompt: string, signal?: AbortSignal) {
  if (!isRecallable(prompt)) {
    return [];
  }

  const use = await usable($);

  if (!use) {
    return [];
  }

  const { bin, tools, cwd, now, status } = use;

  const terms = searchTerms(prompt);
  const last = terms ? state.searched.get(terms) : undefined;
  const search = terms !== "" && (last === undefined || now - last >= SEARCH_TTL_MS);
  const briefing = !state.briefed;

  const [priorityRaw, memoryRaw, code, map, recent] = await Promise.all([
    cli($, bin, ["memory", "list", "--priority", "--limit", "20", "--max-chars", "250"], cwd),
    search ? cli($, bin, ["memory", "search", terms, "--limit", "5", "--max-chars", "300", "--no-recall"], cwd) : "",
    search && isCodePrompt(prompt) ? callText($, tools.search, cwd, { query: terms, limit: 5, code_only: true }) : undefined,
    briefing ? callText($, tools.map, cwd, { limit: 20 }) : undefined,
    briefing ? callText($, tools.memoryList, cwd, { limit: 10 }) : undefined,
  ]);

  if (signal?.aborted) {
    return [];
  }

  state.turns++;

  const checkpoint = state.turns % CHECKPOINT_EVERY === 0
    ? `[graphmind checkpoint — prompt ${state.turns}] Review the last ${CHECKPOINT_EVERY} prompts. Call gm_session_analyze with an array of facts (decisions, conventions, bugs, constraints) that emerged — it batch-saves and deduplicates in one call. Use priority=true for facts needed every session.\n\n`
    : "";

  if (search) {
    if (state.searched.size > 50) {
      state.searched.clear();
    }

    state.searched.set(terms, now);
  }

  const priority = listing(priorityRaw).filter((l) => entryId(l) !== undefined);
  const pids = new Set(priority.flatMap((l) => entryId(l) ?? []));
  const skip = new Set([...state.shown, ...pids]);

  const found: Array<Block> = search
    ? [
      { title: "[graphmind memory] Relevant:", lines: listing(memoryRaw).filter((l) => !l.startsWith("!") && !skip.has(entryId(l) ?? "")).slice(0, 5) },
      { title: "[graphmind code] Relevant symbols:", lines: (code ?? "").split("\n").slice(0, 30) },
    ]
    : [];

  let head = checkpoint;
  let blocks: Array<Block>;

  if (briefing) {
    head = `[graphmind] Project indexed and ready. Use MCP tools (gm_search, gm_fn, gm_deps, gm_map, gm_outline, gm_query) for code exploration.\n\n${checkpoint}`;

    blocks = [
      { title: "Project status:", lines: status.split("\n").slice(0, 10) },
      { title: "Structure:", lines: (map ?? "").split("\n").slice(0, 20) },
      { title: "★ Priority context (always active):", lines: priority },
      { title: "Recent memories:", lines: listing(recent ?? "").filter((l) => !pids.has(/\(id: ([0-9a-f]{8})/.exec(l)?.[1] ?? "")).slice(0, 5) },
      { title: "", lines: [AUTO_MEMORY] },
    ];
  } else {
    blocks = [{ title: "[graphmind ★ new priority context]", lines: priority.filter((l) => !state.shown.has(entryId(l) ?? "")) }, ...found];
  }

  const out = fit(head, blocks);
  const rec = briefing ? fit("", found).text.trimEnd() : "";

  for (const l of priority) {
    const id = entryId(l);

    if (id && out.whole.has(l)) {
      state.shown.add(id);
    }
  }

  state.briefed = true;

  return [out.text.trimEnd(), rec].filter(Boolean);
}

async function onSessionStart($: Engine, e: unknown, next: Next<unknown, unknown>) {
  state = fresh();

  const r = await next(e);

  // oxlint-disable-next-line landmines/no-silent-catch -- fail open: this background step is best effort
  void $.clock.now().then((now) => graphmindBin($, now)).then((bin) => {
    if (!bin) {
      $.ui.toast("graphmind-helper: the graphmind binary was not found (PATH, ~/.graphmind/bin, ~/.local/bin, /usr/local/bin); the plugin's recall, nudge and MCP server stay off until it is installed (https://github.com/aouicher/graphmind)", { timeoutMs: TOAST_MS });
    }
  }).catch(() => {});

  return r;
}

async function onSessionEnd(_$: Engine, e: unknown, next: Next<unknown, unknown>) {
  state = { ...fresh(), bin: state.bin, wired: state.wired };

  return next(e);
}

async function onSessionCompact(_$: Engine, e: CompactEvent, next: Next<CompactEvent, unknown>) {
  const r = await next(e);

  const skipped = r !== null && typeof r === "object" && (r as { skip?: unknown }).skip !== undefined;

  if (e.trigger === "precompute" || e.agentId !== undefined || skipped) {
    return r;
  }

  state = { ...fresh(), bin: state.bin, wired: state.wired, tools: state.tools, ready: state.ready };

  return r;
}

async function onPromptSubmit($: Engine, e: PromptEvent, next: Next<PromptEvent, unknown>) {
  if (e.origin?.kind === "plugin" || e.isMeta || e.command) {
    return next(e);
  }

  const added = await recallFor($, e.text, next.signal).catch(() => []);

  return next(added.length ? { ...e, context: [...(e.context ?? []), ...added] } : e);
}

async function onToolCall($: Engine, e: ToolCall, next: Next<ToolCall, ToolResult>) {
  const r = await next(e);

  if (state.nudged || !shouldNudge(e)) {
    return r;
  }

  try {
    if (!(await usable($))) {
      return r;
    }

    if (next.signal?.aborted || state.nudged) {
      return r;
    }

    state.nudged = true;

    return { ...r, context: [...(Array.isArray(r.context) ? r.context as Array<unknown> : []), NUDGE] };
  } catch {
    return r;
  }
}

/**
 * Module entry point called by the engine.
 *
 * @param on - Registers a hook for an event.
 */
export const register = (on: On) => {
  on("session.start", onSessionStart);

  on("session.end", onSessionEnd);

  on("session.compact", onSessionCompact);

  on("prompt.submit", onPromptSubmit);

  on("tool.call", onToolCall);
};
