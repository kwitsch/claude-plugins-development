import type { Args, EngineInterface, EventResult, Next, Register } from "claude-code";
import { entryId, fit, listing } from "./memory.js";
import type { Block } from "./memory.js";
import { shouldNudge } from "./nudge.js";
import { isCodePrompt, isRecallable, NUDGE, searchTerms } from "./terms.js";
import { binaryPaths, resolveTools, SETUP_SCRIPTS } from "./tools.js";
import type { GmTools } from "./tools.js";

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

function fresh() {
  return { ready: new Map<string, { status?: string; at: number }>(), briefed: false, nudged: false, turns: 0, shown: new Set<string>(), searched: new Map<string, number>() };
}

function textOf(r: EventResult<"tool.call">) {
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

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

function debug($: EngineInterface, text: string) {
  try {
    $.ui.log(text, { to: "debug" });

    return true;
  } catch {
    return false;
  }
}

async function callText(
  $: EngineInterface,
  tool: GmTools[keyof GmTools],
  cwd: string,
  input: Record<string, string | number | boolean> = {},
) {
  return textOf(await $.tool.call({ tool, project: cwd, ...input }).catch(() => ({ deny: "failed" })));
}

async function graphmindBin($: EngineInterface, now: number) {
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

async function cli($: EngineInterface, bin: string, args: Array<string>, cwd: string) {
  try {
    const r = await $.process.run([bin, ...args], { cwd, timeoutMs: RUN_MS });

    return r.exitCode === 0 ? r.stdout : "";
  } catch {
    return "";
  }
}

async function setupWired($: EngineInterface) {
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
  } catch (error) {
    debug($, `reading the user settings for graphmind setup's hooks failed: ${messageOf(error)}`);
  }

  state.wired = wired;

  return wired;
}

async function graphmindTools($: EngineInterface, now: number) {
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

async function usable($: EngineInterface) {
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

async function recallFor($: EngineInterface, prompt: string, signal?: AbortSignal) {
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

async function onSessionStart($: EngineInterface, e: Args<"session.start">, next: Next<"session.start">) {
  state = fresh();

  const r = await next(e);

  void $.clock.now().then((now) => graphmindBin($, now)).then((bin) => {
    if (!bin) {
      $.ui.toast("graphmind-helper: the graphmind binary was not found (PATH, ~/.graphmind/bin, ~/.local/bin, /usr/local/bin); the plugin's recall, nudge and MCP server stay off until it is installed (https://github.com/aouicher/graphmind)", { timeoutMs: TOAST_MS });
    }
  }).catch((error: unknown) => {
    debug($, `looking up the graphmind binary failed: ${messageOf(error)}`);
  });

  return r;
}

async function onSessionEnd(_$: EngineInterface, e: Args<"session.end">, next: Next<"session.end">) {
  state = { ...fresh(), bin: state.bin, wired: state.wired };

  return next(e);
}

async function onSessionCompact(_$: EngineInterface, e: Args<"session.compact">, next: Next<"session.compact">) {
  const r = await next(e);

  const skipped = r !== null && typeof r === "object" && (r as { skip?: unknown }).skip !== undefined;

  if (e.trigger === "precompute" || e.agentId !== undefined || skipped) {
    return r;
  }

  state = { ...fresh(), bin: state.bin, wired: state.wired, tools: state.tools, ready: state.ready };

  return r;
}

async function onPromptSubmit($: EngineInterface, e: Args<"prompt.submit">, next: Next<"prompt.submit">) {
  if (e.origin?.kind === "plugin" || e.isMeta || e.command) {
    return next(e);
  }

  const added = await recallFor($, e.text, next.signal).catch(() => []);

  return next(added.length ? { ...e, context: [...(e.context ?? []), ...added] } : e);
}

async function onToolCall($: EngineInterface, e: Args<"tool.call">, next: Next<"tool.call">) {
  const r = await next(e);

  if (state.nudged || !shouldNudge(e) || r.deny !== undefined) {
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

    return { ...r, context: [...(r.context ?? []), NUDGE] };
  } catch {
    return r;
  }
}

/**
 * Module entry point called by the engine.
 *
 * @param on - Registers a hook for an event.
 */
export const register: Register = (on) => {
  on("session.start", onSessionStart);

  on("session.end", onSessionEnd);

  on("session.compact", onSessionCompact);

  on("prompt.submit", onPromptSubmit);

  on("tool.call", onToolCall);
};
