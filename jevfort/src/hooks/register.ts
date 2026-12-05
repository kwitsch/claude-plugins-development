import { nextActionQuestion, pickCandidate, singleActionQuestion, taskEndQuestion } from "./actions.js";
import { GENERAL, SWITCH_AT } from "./agents.js";
import { CACHE_TTL, cacheColor, cacheLabel, minutesLeft, nextTtl } from "./cache.js";
import type { CacheTtl } from "./cache.js";
import { bash, clipScript, MAX_READS, MAX_STATS, sameCall } from "./candidates.js";
import type { Candidate } from "./candidates.js";
import { compactDue } from "./compact-due.js";
import { compactInstructions, compactItems, RELEVANCE } from "./compact.js";
import { clip, splitTurn, summarize, toolCalls } from "./context.js";
import { text } from "./context.js";
import { effortQuestion, mechanicalQuestion, stepEffortQuestion } from "./effort-questions.js";
import { EFFORT_ORDER, isEffort, STEP_EFFORT_CUTS } from "./effort.js";
import type { Effort } from "./effort.js";
import { bounds, estimateEffort, inBandRange, modelFamily } from "./estimate.js";
import type { EstimateBounds, EstimateModel } from "./estimate.js";
import { COMPACT_MAX_TOKENS, COMPACT_MODEL, COMPACT_SYSTEM, haikuTranscript } from "./haiku.js";
import { choice, isAnswer, isRecord, noul, score } from "./jev/answers.js";
import { COMPACT_API_TIMEOUT_S, COMPACT_TIMEOUT_MS, HAIKU_API_TIMEOUT_S, HAIKU_TIMEOUT_MS } from "./jev/model-timeouts.js";
import { JEV_API_TIMEOUT_S, MAX_PAUSE_MS, PAUSE_MS, TIMEOUT_MS } from "./jev/timeouts.js";
import { JEV_REQUEST, JEV_TOOL_PREFIX, JEV_TOOLS, MAX_CHOICE_OPTIONS, MAX_ERROR, missingJevTools } from "./jev/tools.js";
import type { Answer, JevResult, Question } from "./jev/types.js";
import { mentionedPaths, quotedTerms } from "./mentions.js";
import { EVERY_TURN_MODELS, inScratchpad } from "./policy.js";
import { absolute, isSafeScript, isSafeToOffer, SAFE_MAKE } from "./safety.js";
import { AUTH_TOOL, BUILTIN_COMMANDS, dedupeSkills, relevant, SKILL_BLOCKLIST_KEY } from "./skills.js";
import { SUMMARY_MODEL, SYSTEM } from "./summarize.js";
import type { ModelUsage, Summary } from "./summarize.js";
import type { Json, SessionMessage, ToolUse, TurnContext } from "./transcript.js";

/** One entry of `$.command.list()`. */
type CommandInfo = { name: string; description: string; source: string };

/** One entry of `$.tool.list()`. */
type ToolInfo = { name: string; description: string; mcp?: boolean };

/** What `$.model.complete` resolves. */
type Completion = { isAnswered: true; text: string; usage: ModelUsage } | { isAnswered: false; reason: string };

/** The part of the engine interface `$` this module uses. */
type Engine = {
  /** Time. */
  clock: {
    now(): Promise<number>;
    /** Calls `fn` once after `ms` unless cancelled (the budget races cancel it: `sleep` has no cancel and stays pending). */
    after(ms: number, fn: () => void): { cancel(): void };
    /** Calls `fn` every `ms` until cancelled; the engine does not wait for `fn`, so a slow call overlaps the next. */
    every(ms: number, fn: () => void): { cancel(): void };
  };
  /** Environment of the Claude Code process. */
  env: { get(name: string): Promise<string | undefined> };
  /** This plugin's key-value store. */
  store: { get(key: string): Promise<Json | undefined>; set(key: string, value: Json): Promise<void> };
  /** The session's transcript, directory and id. */
  session: {
    messages(opts: { agentId?: string }): Promise<Array<SessionMessage>>;
    cwd(): Promise<string>;
    id(): Promise<string>;
    /** The context fill (`percent`, 0–100) and token counts. */
    usage(): Promise<{ context: { tokens?: number; window?: number; percent?: number } }>;
  };
  /** Filesystem. */
  fs: {
    exists(path: string): Promise<boolean>;
    stat(path: string): Promise<{ kind: string; size: number; isLink?: boolean }>;
    read(path: string): Promise<string>;
  };
  /** Slash commands. */
  command: {
    list(): Promise<Array<CommandInfo>>;
    /** Runs a slash command as if typed: queued until the session is idle, resolves once it ran, rejects when refused. */
    run(spec: { command: string; args: string }): Promise<void>;
  };
  /** Tools: the listed ones, and calling one (the jev-api tools). */
  tool: {
    list(): Promise<Array<ToolInfo>>;
    /** Runs a tool through every hook but the calling one; resolves its result or `{ deny }` (it rejects only for an unknown tool or an abort). */
    call(input: { tool: string } & Payload): Promise<ToolResult>;
  };
  /** Model requests. */
  model: { complete(spec: { model: string; system: string; prompt: string; maxTokens: number; timeoutMs: number }): Promise<Completion> };
  /** User interface. */
  ui: {
    /** Writes a line to Claude Code's debug log (`--debug`) with `{ to: "debug" }`; without it the line goes to the transcript, so every caller passes it. */
    log(text: string, options?: { to?: "transcript" | "debug" }): void;
    /** Redraws the render sites of an event (the effort band). */
    invalidate(event: "ui.render"): void;
    resolve(e: unknown): {
      /** Layout container. */
      Box: (props: Payload) => Payload;
      /** Styled text run. */
      Text: (props: Payload) => Payload;
      /** Pressable button. */
      Button: (props: Payload) => Payload;
    };
  };
};

/** Continues the hook chain with an event; `origin` names the plugin whose call raised the event (typed structurally, as the engine passes it). */
type Next<E, R> = ((e: E) => Promise<R>) & { readonly origin?: { readonly plugin: string } };

/** A function hook taking event `E` and resolving `R`. */
type Hook<E, R> = ($: Engine, e: E, next: Next<E, R>) => Promise<R>;

interface Payload {
  // oxlint-disable-next-line quality/no-unsafe-dictionary-type -- engine event, tool and UI payloads are owned by the engine and open-ended
  [key: string]: unknown;
}

/** A step's token usage as `turn.step` reports it; `null` when unknown. */
type Usage = Record<string, Json> | null;

/** One chunk of a `turn.step` stream. */
type Chunk =
  | { kind: "text"; index: number; text: string }
  | { kind: "tool"; index: number; id: string; name: string }
  | { kind: "input"; index: number; json: string }
  | { kind: "stop"; stopReason: string; usage: Usage };

/** What a `turn.step` run returns when it ends. */
type StepResult = { turnId: string; index: number; answer: string; toolUses: ReadonlyArray<{ name: string; input?: unknown }>; stopReason: string; usage: Usage };

/** A `turn.step` run: the step's stream, ending in its result. */
type StepRun = AsyncGenerator<Chunk, StepResult, unknown>;

/** A `turn.step` event. */
type Step = { turnId: string; index: number; model: string; effort?: unknown; agentId?: string } & Payload;

/** A `tool.call` event. */
type ToolCall = { tool: string; tool_use_id?: string; agentId?: string } & Payload;

/** A `tool.call` event of the Agent tool. */
type AgentCall = ToolCall & { subagent_type?: string; prompt: string; description: string };

/** A `tool.call` result. */
type ToolResult = { deny?: unknown; isError?: boolean } & Payload;

/** A `tool.check` event. */
type Check = { tool: string; tool_use_id?: string; agentId?: string; input?: unknown } & Payload;

/** A `tool.check` result; `rule` is the settings rule that decided, absent for a tool's own check. */
type Verdict = { decision: string; reason?: string; rule?: string } & Payload;

/** An `agent.offer` event. */
type OfferEvent = { agent: string; description: string } & Payload;

/** A `session.compact` event. */
type CompactEvent = { agentId?: string; trigger: string; messages: ReadonlyArray<SessionMessage>; instructions?: string } & Payload;

interface EffortBand {
  configured?: Effort;
  chosen?: Effort;
}

interface BandStyle {
  bold?: true;
  color?: "blue";
  dimColor?: true;
}

/** A `ui.render` event of the band above the prompt. */
type Rendered = Payload | undefined;

type BandEvent = { props: { hasSurvey: boolean } } & Payload;

/** A `turn.complete` event. */
type TurnEnd = { turnId: string; reason?: string; agentId?: string; answer?: string } & Payload;

type PathScan = {
  request?: string;
  steps: number;
  calls: Set<number>;
  paths: Set<string>;
};

// oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
const newScan = (): PathScan => ({ steps: 0, calls: new Set(), paths: new Set() });

type StatCache = Map<string, { kind: string; size: number; isLink?: boolean } | undefined>;

type TurnCache = {
  statted: StatCache;
  scan: PathScan;
  cwd?: string;
  project?: Array<Candidate>;
};

// oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
const newCache = (): TurnCache => ({ statted: new Map(), scan: newScan() });

/** The `on` the engine passes to `register`, one overload per hooked event. */
type On = {
  (event: "session.start", hook: Hook<unknown, unknown>): void;
  /** Raised for /clear and an in-process /resume, where no `session.start` follows. */
  (event: "session.end", hook: Hook<unknown, unknown>): void;
  (event: "turn.complete", hook: Hook<TurnEnd, unknown>): void;
  (event: "tool.call", hook: Hook<ToolCall, ToolResult>): void;
  (event: "tool.call", matcher: { tool: "Agent" }, hook: Hook<AgentCall, ToolResult>): void;
  (event: "turn.step", hook: ($: Engine, e: Step, next: (e: Step) => StepRun) => StepRun): void;
  (event: "tool.check", hook: Hook<Check, Verdict>): void;
  (event: "agent.offer", hook: Hook<OfferEvent, unknown>): void;
  (event: "session.compact", hook: Hook<CompactEvent, unknown>): void;
  /** Registers the effort band render hook for the `AbovePrompt` site. */
  (event: "ui.render", matcher: { component: "AbovePrompt" }, hook: ($: Engine, e: BandEvent, next: (e: BandEvent) => Rendered | Promise<Rendered>) => Rendered | Promise<Rendered>): void;
};

/** The plugin options the engine passes to `register` (the manifest's `userConfig` values). */
type Options = Partial<Payload>;

const CACHE_TICK_MS = 15_000;
const MAX_TAKES_PER_TURN = 3;
const WRITE_TOOLS = new Set(["Edit", "Write", "NotebookEdit"]);

function settled(base: Verdict) {
  return base.decision === "deny" || base.decision === "allow" || (base.decision === "ask" && base.rule !== undefined);
}

const SINGLE_ACTION = 0.8;
const REFUSED = /^(The user doesn't want to proceed with this tool use|Permission for this tool use was denied|Permission to use .*has been denied|Hook '[^']*' blocked)/s;
// oxlint-disable-next-line unicorn/prefer-native-coercion-functions -- String(unknown) trips typescript/no-base-to-string; this wrapper is the one place
const asText = (v: unknown) => String(v);

const jevPause = { until: 0, ms: 0, at: 0, error: "" };

const API_TIMEOUT = /\btimeout after \d+ms\b/;

function pauseAfterTimeout(startedAt: number, budgetMs: number, error: string) {
  if (startedAt < jevPause.until) {
    return;
  }

  jevPause.ms = jevPause.ms ? Math.min(jevPause.ms * 2, MAX_PAUSE_MS) : PAUSE_MS;
  jevPause.until = startedAt + budgetMs + jevPause.ms;
  jevPause.at = startedAt;
  jevPause.error = error;
}

// oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
const clipped = (r: JevResult): JevResult => (r.ok ? r : { ok: false, error: clip(r.error, MAX_ERROR) });

type ReadResult = { ok: true; text: string } | { ok: false; error: string };

function resultParts(r: ToolResult) {
  if (typeof r.text === "string" && r.text !== "") {
    return r.text;
  }

  if (typeof r.result === "string") {
    return r.result;
  }

  const parts: ReadonlyArray<unknown> = Array.isArray(r.result) ? r.result : [];

  return parts.map((p) => (isRecord(p) && p["type"] === "text" && typeof p["text"] === "string" ? p["text"] : "")).join("");
}

// oxlint-disable-next-line landmines/no-explicit-return-types -- the declared union is what lets askJev narrow read.text after read.ok
function resultText(r: ToolResult): ReadResult {
  if (r.deny !== undefined) {
    return { ok: false, error: asText(r.deny) };
  }

  const text = resultParts(r);

  if (r.isError === true) {
    return { ok: false, error: text === "" ? "request: no result" : text };
  }

  return text === "" ? { ok: false, error: "request: no result" } : { ok: true, text };
}

// oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
async function askJev($: Engine, state: unknown, questions: Record<string, Question>, slow = false): Promise<JevResult> {
  const startedAt = await $.clock.now().catch(() => Date.now());

  if (startedAt < jevPause.at) {
    Object.assign(jevPause, { until: 0, ms: 0, at: 0, error: "" });
  }

  if (startedAt < jevPause.until) {
    return { ok: false, error: `paused for ${Math.ceil((jevPause.until - startedAt) / 1000)} s after a timeout (${jevPause.error})` };
  }

  if (!haikuPath && !turnRunning) {
    readBetweenTurns = true;
  }

  const haiku = await (haikuPath ??= Promise.all([$.env.get("TYPESAFE_API_KEY"), $.env.get("TYPESAFE_BASE_URL"), $.env.get("JEV_URL")]).then((vals) => !vals.some((v) => v?.trim()), () => true));

  const budgetMs = haiku ? HAIKU_TIMEOUT_MS : slow ? COMPACT_TIMEOUT_MS : TIMEOUT_MS;
  const apiTimeoutS = haiku ? HAIKU_API_TIMEOUT_S : slow ? COMPACT_API_TIMEOUT_S : JEV_API_TIMEOUT_S;
  const entries = Object.entries(questions);

  // oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
  const call = (async (): Promise<Record<string, Answer>> => {
    const read = resultText(await $.tool.call({ tool: JEV_REQUEST, state: JSON.stringify(state), questions: entries.map(([, q]) => q), timeout: apiTimeoutS }));

    if (!read.ok) {
      throw new Error(read.error);
    }

    let list: unknown;

    try {
      list = JSON.parse(read.text);
    } catch {
      throw new Error("request: result is not JSON");
    }

    if (!Array.isArray(list) || list.length !== entries.length) {
      throw new Error(`request: expected ${entries.length} answers`);
    }

    return Object.fromEntries(entries.map(([id, q], i) => {
      const answer: unknown = list[i];

      if (!isAnswer(answer, q.type)) {
        throw new Error(`request: no valid ${q.type} answer for questions[${i}]`);
      }

      return [id, answer];
    }));
  })();

  // oxlint-disable-next-line landmines/no-silent-catch -- late rejection of an already answered call: only keep it from going unhandled
  call.catch(() => undefined);

  const timer = deadline($, budgetMs);

  try {
    const answers = await Promise.race([call, timer.elapsed]);

    if (!answers) {
      pauseAfterTimeout(startedAt, budgetMs, `timeout after ${budgetMs}ms`);

      return clipped({ ok: false, error: `timeout after ${budgetMs}ms` });
    }

    jevPause.ms = 0;
    jevPause.until = 0;

    return clipped({ ok: true, answers });
  } catch (error_) {
    const error = error_ instanceof Error ? error_.message : String(error_);
    const timedOut = API_TIMEOUT.exec(error);

    if (timedOut) {
      pauseAfterTimeout(startedAt, budgetMs, timedOut[0]);
    }

    return clipped({ ok: false, error });
  } finally {
    timer.cancel();
  }
}

function deadline($: Engine, ms: number) {
  let timer: { cancel(): void } | undefined;

  const elapsed = new Promise<undefined>((resolve) => {
    timer = $.clock.after(ms, () => resolve(undefined));
  });

  return { elapsed, cancel: () => timer?.cancel() };
}

let jevTools: Promise<Array<string>> | undefined;
let toolListing: Promise<Array<ToolInfo>> | undefined;
let skillList: Promise<Array<CommandInfo>> | undefined;
let haikuPath: Promise<boolean> | undefined;
let jevMissingAt: number | undefined;
const JEV_MISSING_TTL_MS = 5000;
let readBetweenTurns = false;

function dropTurnReads() {
  readBetweenTurns = false;

  jevTools = undefined;

  toolListing = undefined;

  skillList = undefined;

  haikuPath = undefined;

  jevMissingAt = undefined;
}

let jevState: string | undefined;
let bandStale = false;

let cacheExpires = 0;
let cacheTtl: CacheTtl = "1h";
let lastResponseAt: number | undefined;
let shownMinutes: number | null = null;
let turnRunning = false;
let cacheCompacted = false;
let compactQueued = false;
let cacheTimer: { cancel(): void } | undefined;

function redraw($: Engine) {
  try {
    $.ui.invalidate("ui.render");
  } catch {}
}

function showMinutes($: Engine, minutes: number | null) {
  if (minutes === shownMinutes) {
    return;
  }

  shownMinutes = minutes;

  redraw($);
}

function resetCache($: Engine) {
  cacheExpires = 0;

  cacheTtl = "1h";

  lastResponseAt = undefined;

  cacheCompacted = false;

  compactQueued = false;

  shownMinutes = null;

  redraw($);
}

async function cacheTick($: Engine, autoCompactPercent: number) {
  if (cacheExpires <= 0 && shownMinutes === null) {
    return;
  }

  const expires = cacheExpires;

  const now = await $.clock.now();

  if (cacheExpires !== expires) {
    return;
  }

  const minutes = minutesLeft(expires, now);

  showMinutes($, minutes);

  if (turnRunning || autoCompactPercent <= 0 || !compactDue(expires, now, cacheTtl) || cacheCompacted) {
    return;
  }

  const percent = (await $.session.usage()).context.percent ?? 0;

  if (!Number.isFinite(percent) || percent < autoCompactPercent || cacheCompacted || turnRunning || cacheExpires !== expires) {
    return;
  }

  cacheCompacted = true;

  await $.command.run({ command: "compact", args: "" }).catch(() => undefined);
}

async function* cacheWatch($: Engine, original: Step, run: StepRun) {
  const result = yield* run;

  if (original.agentId === undefined && result.usage) {
    try {
      const now = await $.clock.now();

      cacheTtl = nextTtl(result.usage, cacheTtl, lastResponseAt === undefined ? undefined : now - lastResponseAt);

      lastResponseAt = now;

      cacheExpires = now + CACHE_TTL[cacheTtl];

      cacheCompacted = false;

      showMinutes($, minutesLeft(cacheExpires, now));
    } catch {}
  }

  return result;
}

async function withJevRanking($: Engine, e: CompactEvent) {
  if ((await jevMissing($)).length) {
    return e;
  }

  if (e.trigger !== "manual" && e.trigger !== "auto") {
    return e;
  }

  const items = compactItems(e.messages);

  if (items.length < 3) {
    return e;
  }

  const request = turnOf([...e.messages])?.request ?? "";
  const questions: Record<string, Question> = {};

  items.forEach((it, i) => {
    questions[`item_${i}`] = {
      type: "score",
      instructions: `How relevant is this earlier tool call and its result to continuing the work on \`request\`? Call: ${it.label}. Result: ${it.result || "(no output)"}`,
      criteria: RELEVANCE,
    };
  });

  const r = await askJev($, { request: clip(request, 2000), item_count: items.length }, questions, true);

  if (!r.ok) {
    return e;
  }

  const scores = items.map((_, i) => score(r.answers, `item_${i}`)?.score);
  const added = compactInstructions(items, scores);

  return added ? { ...e, instructions: e.instructions ? `${e.instructions}\n\n${added}` : added } : e;
}

async function jevMissing($: Engine) {
  const cached = jevTools;

  if (cached !== undefined && jevMissingAt !== undefined) {
    const now = await $.clock.now().catch(() => Date.now());

    if (jevTools === cached && jevMissingAt !== undefined && now - jevMissingAt >= JEV_MISSING_TTL_MS) {
      jevTools = undefined;

      toolListing = undefined;

      jevMissingAt = undefined;
    }
  }

  if (!jevTools && !turnRunning) {
    readBetweenTurns = true;
  }

  if (jevTools) {
    return jevTools;
  }

  const listedAt = $.clock.now().catch(() => Date.now());

  const listing: Promise<Array<string>> = (toolListing = $.tool.list())
    .then((t) => missingJevTools(t.map((x) => x.name)))
    .catch(() => [...JEV_TOOLS])
    .then(async (missing) => {
      const at = missing.length ? await listedAt : undefined;

      if (jevTools === listing) {
        jevMissingAt = at;
      }

      if (jevState !== undefined) {
        jevApply($, missing);
      }

      return missing;
    });

  jevTools = listing;

  return listing;
}

function jevApply($: Engine, missing: Array<string>) {
  const key = missing.join(", ");

  if (key === jevState && !bandStale) {
    return;
  }

  jevState = key;

  bandStale = false;

  redraw($);
}

async function readTurn($: Engine, agentId?: string) {
  return turnOf(await $.session.messages(agentId ? { agentId } : {}));
}

// oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
function turnOf(messages: Array<SessionMessage> | undefined): TurnContext | undefined {
  if (!Array.isArray(messages)) {
    return undefined;
  }

  return splitTurn(messages);
}

function previousReply(messages: Array<SessionMessage> | undefined) {
  if (!Array.isArray(messages)) {
    return undefined;
  }

  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];

    if (m.role === "assistant" && m.text.trim()) {
      return m.text.length > 800 ? `…${m.text.slice(-800).replace(/^[\uDC00-\uDFFF]/, "")}` : m.text;
    }
  }

  return undefined;
}

async function packageRunner($: Engine, cwd: string) {
  const locks = [["pnpm-lock.yaml", "pnpm"], ["yarn.lock", "yarn"], ["bun.lockb", "bun"], ["bun.lock", "bun"]] as const;

  const found = await Promise.all(locks.map(([file]) => $.fs.exists(`${cwd}/${file}`).catch(() => false)));

  return locks.find((_, i) => found[i])?.[1] ?? "npm";
}

async function projectCommands($: Engine, cwd: string) {
  const out: Array<Candidate> = [];
  const has = (file: string) => $.fs.exists(`${cwd}/${file}`).catch(() => false);
  const read = (file: string) => $.fs.read(`${cwd}/${file}`).catch(() => undefined);

  const [git, pkg, makefile, cargo, gomod, pytestIni, conftest, pyproject] = await Promise.all([has(".git"), read("package.json"), read("Makefile"), has("Cargo.toml"), has("go.mod"), has("pytest.ini"), has("conftest.py"), read("pyproject.toml")]);

  if (git) {
    out.push(bash("git status --short && git diff --stat", "Show what changed: which files are modified, staged or untracked, with a per-file count of changed lines"), bash("git diff", "Show the full line-by-line diff of unstaged changes"), bash("git log --oneline -n 15", "Show the 15 most recent commits"));
  }

  if (typeof pkg === "string") {
    let scripts: Record<string, string> = {};

    try {
      const parsed: unknown = JSON.parse(pkg.replace(/^\uFEFF/, ""));
      const found = isRecord(parsed) ? parsed["scripts"] : undefined;

      scripts = isRecord(found) ? Object.fromEntries(Object.entries(found).filter((entry): entry is [string, string] => typeof entry[1] === "string")) : {};
    } catch {
    }

    const runner = await packageRunner($, cwd);

    for (const name of Object.keys(scripts).filter((n) => isSafeScript(n) && typeof scripts[n] === "string")) {
      const command = name === "test" && runner !== "bun" ? `${runner} test` : `${runner} run ${name}`;

      out.push(bash(command, `Run the project's "${name}" script (${clipScript(scripts[name])})`));
    }
  }

  if (typeof makefile === "string") {
    const targets = new Set([...makefile.matchAll(/^([A-Za-z][\w-]*):(?!=)/gm)].map((m) => m[1]));

    for (const t of [...targets].filter((t) => SAFE_MAKE.test(t))) {
      out.push(bash(`make ${t}`, `Run the Makefile's "${t}" target`));
    }
  }

  if (cargo) {
    out.push(bash("cargo test", "Run the Rust tests"), bash("cargo check", "Type-check the Rust project"), bash("cargo clippy", "Lint the Rust project"));
  }

  if (gomod) {
    out.push(bash("go test ./...", "Run the Go tests"), bash("go vet ./...", "Vet the Go code"), bash("go build ./...", "Build the Go packages"));
  }

  if (pytestIni || conftest || /\[tool\.pytest/.test(String(pyproject ?? ""))) {
    out.push(bash("python -m pytest -q", "Run the Python tests"));
  }

  return out;
}

async function buildCandidates($: Engine, request: string, steps: ReadonlyArray<SessionMessage>, calls: ReadonlyArray<ToolUse>, stepIndex: number, cache: TurnCache = newCache()) {
  const { statted } = cache;

  const cwd = await $.session.cwd();

  if (cache.cwd !== cwd) {
    cache.cwd = cwd;
    cache.project = undefined;
  }

  const out: Array<Candidate> = [];

  if (cache.scan.request !== undefined && (cache.scan.request !== request || steps.length < cache.scan.steps)) {
    cache.scan = newScan();
  }

  const { scan } = cache;
  const texts = scan.request === undefined ? [request] : [];

  scan.request = request;

  for (; scan.steps < steps.length; scan.steps++) {
    texts.push(steps[scan.steps].text);
  }

  calls.forEach((c, i) => {
    if (c.text === undefined || scan.calls.has(i)) {
      return;
    }

    scan.calls.add(i);

    texts.push(c.text);
  });

  const alreadyRead = new Set(calls.flatMap((c) => (c.tool === "Read" ? [absolute(cwd, text(c.input.file_path))] : [])));
  const offered = new Set<string>();
  let reads = 0;
  let probes = 0;

  for (const p of mentionedPaths(texts, scan.paths)) {
    if (reads >= MAX_READS) {
      break;
    }

    if (p.startsWith("~")) {
      continue;
    }

    const file = absolute(cwd, p);

    if (offered.has(file) || alreadyRead.has(file) || !isSafeToOffer(file, cwd)) {
      continue;
    }

    if (!statted.has(file)) {
      if (probes >= MAX_STATS) {
        continue;
      }

      probes += 1;

      statted.set(file, await $.fs.stat(file).catch(() => undefined));
    }

    const stat = statted.get(file);

    if (stat?.kind !== "file" || stat.isLink || stat.size > 2_000_000) {
      continue;
    }

    out.push({ key: `read ${p}`, description: `Read the file ${p}`, tool: "Read", input: { file_path: file } });

    offered.add(file);

    reads += 1;
  }

  for (const term of quotedTerms(request)) {
    out.push(bash(`grep -rnF --exclude-dir=node_modules --exclude-dir=.git -- '${term}' .`, `Search the project for the text "${term}"`));
  }

  out.push(...(cache.project ??= await projectCommands($, cwd)));

  if (stepIndex === 0) {
    for (const c of relevant(request, await offerableSkills($))) {
      out.push({ key: `skill ${c.name}`, description: `Use the skill or command "${c.name}": ${clipScript(c.description)}`, tool: "Skill", input: { skill: c.name } });
    }

    const loaded = new Set(calls.flatMap((c) => (c.tool === "ToolSearch" ? [text(c.input.query)] : [])));

    const tools = (await (toolListing ?? $.tool.list()).catch(() => [])).filter((t) => t.mcp && !AUTH_TOOL.test(t.name) && !t.name.startsWith(JEV_TOOL_PREFIX) && !loaded.has(`select:${t.name}`));

    for (const t of relevant(request, tools)) {
      out.push({ key: `load ${t.name}`, description: `Load the tool ${t.name}: ${clipScript(t.description)}`, tool: "ToolSearch", input: { query: `select:${t.name}`, max_results: 1 } });
    }
  }

  return out.slice(0, MAX_CHOICE_OPTIONS - 1);
}

// oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
async function summarizeResult($: Engine, request: string, action: string, output: string): Promise<Summary> {
  const r = await $.model.complete({
    model: SUMMARY_MODEL,
    system: SYSTEM,
    prompt: `Request: ${clip(request, 2000)}\nAction: ${action}\nOutput:\n${clip(output, 12_000)}`,
    maxTokens: 600,
    timeoutMs: 20_000,
    // oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
  }).catch((error: unknown): Completion => ({ isAnswered: false, reason: String(error).slice(0, 80) }));

  if (!r.isAnswered) {
    return { ok: false, reason: r.reason };
  }

  const text = r.text.trim();

  return text ? { ok: true, text, usage: r.usage } : { ok: false, reason: "empty-reply" };
}

function storedNames(v: unknown) {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

function offerableSkills($: Engine) {
  return (skillList ??= (async () => {
    const commands = await $.command.list().catch(() => []);

    const blocked = new Set(storedNames(await $.store.get(SKILL_BLOCKLIST_KEY).catch(() => undefined)));

    return dedupeSkills(commands.filter((c) => (c.source === "plugin" || c.source === "user") && !BUILTIN_COMMANDS.has(c.name) && !blocked.has(c.name)));
  })());
}

function debugEffort($: Engine, e: Step, source: string, chosen: string | undefined) {
  try {
    $.ui.log(`effort ${e.agentId ? `(agent ${e.agentId}) ` : ""}${String(e.model)}: session ${String(e.effort)} → ${chosen ?? "unchanged"} · ${source}`, { to: "debug" });
  } catch {
  }
}

async function blockSkill($: Engine, name: string) {
  try {
    const list = storedNames(await $.store.get(SKILL_BLOCKLIST_KEY));

    if (!list.includes(name)) {
      await $.store.set(SKILL_BLOCKLIST_KEY, [...list, name]);
    }

    skillList = undefined;
  } catch {
  }
}

async function contextCompact($: Engine, e: TurnEnd, ready: boolean, fromPercent: number, forcePercent: number) {
  if (e.agentId !== undefined || compactQueued || (fromPercent <= 0 && forcePercent <= 0)) {
    return;
  }

  const percent = await fillPercent($);

  const forced = forcePercent > 0 && percent >= forcePercent;

  if (!forced && (fromPercent <= 0 || percent < fromPercent || !ready || e.reason !== "answer")) {
    return;
  }

  if (!forced) {
    const ctx = await readTurn($);

    if (!ctx) {
      return;
    }

    const r = await askJev($, { request: clip(ctx.request, 3000), final_message: clip(e.answer ?? "", 2000), recent: summarize(ctx.steps) }, { end: taskEndQuestion });

    if (!r.ok) {
      return;
    }

    const end = noul(r.answers, "end");

    if (end === undefined || end < 0.5) {
      return;
    }
  }

  if (compactQueued) {
    return;
  }

  compactQueued = true;

  $.command.run({ command: "compact", args: "" }).then(() => {
    compactQueued = false;
  }, () => {
    compactQueued = false;
  });
}

async function fillPercent($: Engine) {
  const reported = (await $.session.usage().catch(() => undefined))?.context.percent ?? 0;

  return Number.isFinite(reported) ? reported : 0;
}

/**
 * Module entry point called by the engine.
 *
 * @param on - Registers a hook for an event.
 * @param options - The manifest's `userConfig` values.
 */
export const register = (on: On, options: Options) => {
  const routing = options.routing !== false;
  const stepEffort = options.stepEffort === true;
  const takeSteps = options.takeSteps !== false;
  const takeThreshold = typeof options.takeThreshold === "number" ? options.takeThreshold : 0.85;
  const subagents = options.subagents !== false;
  const bypass = options.bypass !== false;
  const takeOnlyForBypass = options.takeOnlyForBypass !== false;

  const threshold = (key: string, fallback: number) => {
    const v = options[key];

    return typeof v === "number" ? v : fallback;
  };

  const configuredRange = bounds(options.minEffort, options.maxEffort);
  const effortRange: { minEffort: Effort; maxEffort: Effort } = configuredRange ?? { minEffort: "low", maxEffort: "xhigh" };

  const jevRanking = options.compaction !== false;
  const haikuCompact = options.haikuCompact !== false;
  const autoCompactPercent = threshold("autoCompactPercent", 20);
  const taskCompactPercent = threshold("taskCompactPercent", 80);
  const forceCompactPercent = threshold("forceCompactPercent", 95);

  let band: EffortBand = {};
  let autoOff = false;

  on("ui.render", { component: "AbovePrompt" }, async function onRenderBand($: Engine, e: BandEvent, next: (e: BandEvent) => Rendered | Promise<Rendered>) {
    const effortRow = routing && jevState === "";

    if (e.props.hasSurvey || (!effortRow && shownMinutes === null)) {
      return next(e);
    }

    const { Box, Text, Button } = $.ui.resolve(e);
    const color = shownMinutes === null ? undefined : cacheColor(shownMinutes);
    const cache = shownMinutes === null ? [] : [Text({ ...(color ? { color } : { dimColor: true }), children: [` ${cacheLabel(shownMinutes)}`] })];

    if (!effortRow) {
      return Box({ flexDirection: "column", children: [Box({ flexDirection: "row", children: cache }), await next(e)] });
    }

    return Box({
      flexDirection: "row",
      children: [
        ...EFFORT_ORDER.filter((level) => inBandRange(level, effortRange) || level === band.configured || level === band.chosen).map((level) => {
          const style: BandStyle = {};

          if (level === band.configured) {
            style.bold = true;
          }

          if (level === band.chosen) {
            style.color = "blue";
          }

          if (level !== band.configured && level !== band.chosen) {
            style.dimColor = true;
          }

          return Text({ ...style, children: [`${level} `] });
        }),
        Button({
          key: "auto",
          label: `Jevfort ${autoOff ? "✖️" : "✔️"}`,
          onPress: () => {
            autoOff = !autoOff;

            try {
              $.ui.invalidate("ui.render");
            } catch {
              bandStale = true;
            }
          },
        }),
        ...cache,
      ],
    });
  });

  let agentTurn = 0;

  if (options.agentTypes !== false) {
    const offered = new Map<string, { description: string; turn: number }>();

    on("agent.offer", async function onAgentOffer($: Engine, e: OfferEvent, next: Next<OfferEvent, unknown>) {
      if ((await jevMissing($)).length) {
        return next(e);
      }

      const r = await next(e);

      if (isRecord(r) && r["isOffered"] === false) {
        offered.delete(e.agent);
      } else {
        offered.set(e.agent, { description: e.description, turn: agentTurn });
      }

      return r;
    });

    on("tool.call", { tool: "Agent" }, async function onAgentCall($: Engine, e: AgentCall, next: Next<AgentCall, ToolResult>) {
      if ((await jevMissing($)).length) {
        return next(e);
      }

      const claudeType = e.subagent_type ?? "";
      const latest = Math.max(...[...offered.values()].map((o) => o.turn));

      for (const [name, o] of offered) {
        if (o.turn < latest) {
          offered.delete(name);
        }
      }

      if (offered.size < 2 || !GENERAL.has(claudeType)) {
        return next(e);
      }

      const criteria: Record<string, string> = {};

      for (const [name, o] of [...offered].slice(0, MAX_CHOICE_OPTIONS)) {
        criteria[name] = clip(o.description, 200);
      }

      const r = await askJev(
        $,
        { task: clip(e.prompt, 3000), description: e.description },
        { agent_type: { type: "choice", instructions: "Which agent type is best suited to carry out `task`?", criteria } },
      );

      if (!r.ok) {
        return next(e);
      }

      const answer = choice(r.answers, "agent_type");

      if (!answer) {
        return next(e);
      }

      const p = answer.probabilities[answer.choice] ?? 0;
      const canSwitch = !GENERAL.has(answer.choice) && Object.hasOwn(criteria, answer.choice) && p >= SWITCH_AT;

      return canSwitch ? next({ ...e, subagent_type: answer.choice }) : next(e);
    });
  }

  on("session.compact", async function onCompact($: Engine, e: CompactEvent, next: Next<CompactEvent, unknown>) {
    if (e.agentId) {
      return next(e);
    }

    const ranked = jevRanking ? await withJevRanking($, e) : e;

    if (!turnRunning) {
      dropTurnReads();
    }

    const passOn = async () => {
      const r = await next(ranked);

      if (e.trigger !== "precompute" && (!isRecord(r) || r["skip"] === undefined)) {
        cacheExpires = 0;

        compactQueued = false;
      }

      return r;
    };

    if (!haikuCompact) {
      return passOn();
    }

    if (e.trigger === "precompute") {
      return { skip: "jevfort compacts with Haiku when it is time" };
    }

    const transcript = haikuTranscript(ranked.messages);

    if (transcript === undefined) {
      return passOn();
    }

    const focus = ranked.instructions?.trim();

    const r = await $.model.complete({
      model: COMPACT_MODEL,
      system: COMPACT_SYSTEM,
      prompt: `${transcript}\n\n---\nWrite the summary now.${focus ? `\nThe summary should keep or stress: ${focus}` : ""}`,
      maxTokens: COMPACT_MAX_TOKENS,
      timeoutMs: 240_000,
      // oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
    }).catch((error: unknown): Completion => ({ isAnswered: false, reason: String(error).slice(0, 80) }));

    const text = r.isAnswered ? r.text.trim() : "";
    const written = text.length > 200 && r.isAnswered && r.usage.output_tokens < COMPACT_MAX_TOKENS;

    if (!written) {
      return passOn();
    }

    cacheExpires = 0;

    compactQueued = false;

    return {
      messages: [{
        role: "user" as const,
        text: `This session is being continued from a previous conversation that ran out of context. The summary below covers the earlier portion of the conversation, written by Haiku 5.5 for jevfort.\n\n${text}\n\nContinue the conversation from where it left off without asking the user any further questions.`,
        toolUses: [],
      }],
    };
  });

  const turns = new Map<string, {
    effort?: Effort;
    taken: number;
    bypassId?: string;
    bypassAction?: string;
    cache: TurnCache;
    initial?: Effort;
    seen?: number;
    seenKey?: string;
    stepOff?: boolean;
  }>();

  const firstTurns = new Map<string, { family?: EstimateModel; from: unknown; effort?: Effort }>();
  const ownCalls = new Set<string>();
  let scratchpad: { roots: Array<string>; sid: string } | undefined;

  const forgetConversation = () => {
    firstTurns.clear();

    band = {};

    autoOff = false;

    scratchpad = undefined;
  };

  on("session.start", async function onSessionStart($: Engine, e: unknown, next: Next<unknown, unknown>) {
    forgetConversation();

    resetCache($);

    jevState = undefined;

    bandStale = false;

    cacheTimer?.cancel();

    // oxlint-disable-next-line landmines/no-silent-catch -- fail open: this background step is best effort
    cacheTimer = $.clock.every(CACHE_TICK_MS, () => void cacheTick($, autoCompactPercent).catch(() => undefined));

    const result = await next(e);

    dropTurnReads();

    jevApply($, await jevMissing($));

    readBetweenTurns = false;

    toolListing = undefined;

    return result;
  });

  on("session.end", async function onSessionEnd($: Engine, e: unknown, next: Next<unknown, unknown>) {
    forgetConversation();

    resetCache($);

    return next(e);
  });

  on("turn.complete", async function onTurnComplete($: Engine, e: TurnEnd, next: Next<TurnEnd, unknown>) {
    if (e.agentId === undefined) {
      turnRunning = false;

      agentTurn += 1;
    }

    turns.delete(e.turnId);

    const missing = await jevMissing($);

    if (!turnRunning) {
      dropTurnReads();
    }

    if (missing.length) {
      await contextCompact($, e, false, taskCompactPercent, forceCompactPercent).catch(() => undefined);

      return next(e);
    }

    await contextCompact($, e, true, taskCompactPercent, forceCompactPercent).catch(() => undefined);

    if (!turnRunning) {
      dropTurnReads();
    }

    return next(e);
  });

  on("tool.call", async function onToolCall($: Engine, e: ToolCall, next: Next<ToolCall, ToolResult>) {
    if ((await jevMissing($)).length) {
      return next(e);
    }

    const result = await next(e);

    if (e.tool_use_id && ownCalls.has(e.tool_use_id)) {
      const isError = result.deny !== undefined || result.isError === true;

      ownCalls.delete(e.tool_use_id);

      const skill = e.skill;

      if (isError && e.tool === "Skill" && typeof skill === "string") {
        await blockSkill($, skill);
      }
    }

    return result;
  });

  on("turn.step", async function* onTurnStep($: Engine, e: Step, rawNext: (e: Step) => StepRun) {
    if (e.agentId === undefined) {
      if (!turnRunning && readBetweenTurns) {
        dropTurnReads();
      }

      turnRunning = true;
    }

    const next = (request: Step) => cacheWatch($, e, rawNext(request));

    if ((await jevMissing($)).length) {
      return yield* next(e);
    }

    if (e.agentId && !subagents) {
      return yield* next(e);
    }

    const turn = turns.get(e.turnId) ?? { taken: 0, cache: newCache() };

    turns.set(e.turnId, turn);

    if (routing && e.index === 0 && !e.agentId) {
      band = isEffort(e.effort) ? { configured: e.effort } : {};

      redraw($);
    }

    const messages = await $.session.messages(e.agentId ? { agentId: e.agentId } : {});

    const ctx = turnOf(messages);
    const routed = (step: Step) => (turn.effort ? { ...step, effort: turn.effort } : step);

    const hold = () => {
      const first = firstTurns.get(e.agentId ?? "");
      const family = modelFamily(e.model);
      const held = family && !EVERY_TURN_MODELS.includes(family) && first?.effort && first.family === family && first.from === e.effort ? first.effort : undefined;

      if (!held) {
        return false;
      }

      if (held !== e.effort) {
        turn.effort = held;
      }

      debugEffort($, e, "held", held);

      if (!e.agentId) {
        band.chosen = held;

        redraw($);
      }

      return true;
    };

    const applyEstimate = (effort: Effort, source: string) => {
      debugEffort($, e, `${source}${autoOff ? " · auto off" : ""}`, autoOff ? undefined : effort);

      turn.effort = autoOff || effort === e.effort ? undefined : effort;

      if (!e.agentId) {
        band.chosen = autoOff ? undefined : effort;

        redraw($);
      }
    };

    if (!ctx) {
      if (routing && e.index === 0 && !autoOff) {
        hold();
      }

      return yield* next(routed(e));
    }

    const stepFamily = routing && stepEffort && e.index > 0 && !autoOff && !turn.stepOff ? modelFamily(e.model) : undefined;
    const stepFallback = turn.initial ?? (isEffort(e.effort) ? e.effort : undefined);
    const stepModel = stepFamily && stepFallback && EVERY_TURN_MODELS.includes(stepFamily) ? { family: stepFamily, fallback: stepFallback } : undefined;
    const stepFrom = turn.seen && turn.seen <= ctx.steps.length && JSON.stringify(ctx.steps[turn.seen - 1]) === turn.seenKey ? turn.seen : 0;

    const stepRouted = (r?: JevResult) => {
      if (!stepModel || !r) {
        return routed(e);
      }

      const family = stepModel.family;
      const fallback = stepModel.fallback;

      if (!r.ok) {
        turn.stepOff = true;

        applyEstimate(isEffort(e.effort) ? e.effort : fallback, `step ${e.index} · jev unavailable (${r.error}) · scoring off for this turn`);

        return routed(e);
      }

      turn.seen = ctx.steps.length;
      turn.seenKey = JSON.stringify(ctx.steps.at(-1));

      const answer = score(r.answers, "step_effort");
      const est = estimateEffort(answer, undefined, { model: family, defaultEffort: fallback, ...effortRange }, STEP_EFFORT_CUTS);

      applyEstimate(est.effort, `step ${e.index} · ${est.source}${answer ? ` (score ${answer.score.toFixed(2)})` : ""}`);

      return routed(e);
    };

    const calls = toolCalls(ctx.steps);
    const last = calls.at(-1);

    if (turn.bypassId && e.index > 0) {
      const id = turn.bypassId;

      turn.bypassId = undefined;

      const done = calls.find((c) => c.tool_use_id === id);

      if (done?.text !== undefined && !(done.isError && REFUSED.test(done.text))) {
        const s = await summarizeResult($, ctx.request, turn.bypassAction ?? done.tool, done.text);

        if (s.ok) {
          const usage = { ...s.usage, model: SUMMARY_MODEL };

          yield { kind: "text", index: 0, text: s.text };

          yield { kind: "stop", stopReason: "end_turn", usage };

          return { turnId: e.turnId, index: e.index, answer: s.text, toolUses: [], stopReason: "end_turn", usage };
        }
      }
    }

    const questions: Record<string, Question> = {};
    let candidates: Array<Candidate> = [];

    if (takeSteps && !autoOff && !ctx.command && turn.taken < MAX_TAKES_PER_TURN && (!takeOnlyForBypass || (bypass && e.index === 0 && !e.agentId))) {
      const build = buildCandidates($, ctx.request, ctx.steps, calls, e.index, turn.cache);

      // oxlint-disable-next-line landmines/no-silent-catch -- late rejection of an already answered call: only keep it from going unhandled
      build.catch(() => undefined);

      const timer = deadline($, TIMEOUT_MS);

      try {
        candidates = ((await Promise.race([build, timer.elapsed])) ?? []).filter((c) => !(last && sameCall(last, { tool: c.tool, input: c.input })));
      } finally {
        timer.cancel();
      }

      if (candidates.length) {
        questions.next_action = nextActionQuestion(candidates);
      }
    }

    let estimate: EstimateBounds | undefined;
    let heldApplied = false;
    let firstTurn: { family?: EstimateModel; from: unknown; effort?: Effort } | undefined;

    if (routing && e.index === 0) {
      const sessionEffort = isEffort(e.effort) ? e.effort : undefined;

      if (!autoOff) {
        const loop = e.agentId ?? "";
        const first = firstTurns.get(loop);
        const family = modelFamily(e.model);
        const fresh = !first || first.family !== family;

        if (fresh) {
          firstTurn = { family, from: e.effort };

          firstTurns.set(loop, firstTurn);
        }

        estimate = family && sessionEffort && (fresh || EVERY_TURN_MODELS.includes(family)) ? { model: family, defaultEffort: sessionEffort, ...effortRange } : undefined;

        if (estimate) {
          questions.effort = effortQuestion;
          questions.mechanical = mechanicalQuestion;
        }

        if (!estimate) {
          heldApplied = hold();
        }
      }
    }

    if (bypass && e.index === 0 && questions.next_action && !e.agentId) {
      questions.single_action = singleActionQuestion;
    }

    if (stepModel) {
      questions.step_effort = stepEffortQuestion;
    }

    if (!Object.keys(questions).length) {
      return yield* next(stepRouted());
    }

    const previous = e.index === 0 && !e.agentId ? previousReply(messages) : undefined;

    const state: Payload = { request: clip(ctx.request, 4000) };

    if (previous) {
      state["previous_reply"] = previous;
    }

    state["recent"] = summarize(ctx.steps);

    state["cwd"] = turn.cache.cwd ??= await $.session.cwd();

    if (stepModel) {
      state["effort"] = turn.effort ?? e.effort;
      state["delta"] = summarize(ctx.steps.slice(stepFrom));
    }

    const r = await askJev($, state, questions);

    if (autoOff && heldApplied) {
      turn.effort = undefined;

      if (!e.agentId) {
        band.chosen = undefined;

        redraw($);
      }
    }

    const stepEstimate = stepEffort && estimate && EVERY_TURN_MODELS.includes(estimate.model) ? estimate : undefined;

    if (!r.ok) {
      if (estimate) {
        debugEffort($, e, `jev unavailable (${r.error})`, undefined);
      }

      if (stepEstimate) {
        turn.initial = stepEstimate.defaultEffort;
        turn.stepOff = true;
      }

      return yield* next(stepRouted(r));
    }

    if (estimate) {
      const mechanical = noul(r.answers, "mechanical");
      const effortAnswer = score(r.answers, "effort");
      const est = estimateEffort(effortAnswer, mechanical, estimate);

      if (firstTurn) {
        firstTurn.effort = est.effort;
      }

      applyEstimate(est.effort, `${est.source}${effortAnswer ? ` (score ${effortAnswer.score.toFixed(2)})` : ""}`);

      if (!autoOff && stepEstimate) {
        turn.initial = est.effort;
        turn.seen = ctx.steps.length;
        turn.seenKey = JSON.stringify(ctx.steps.at(-1));
      }
    }

    const answer = choice(r.answers, "next_action");
    const singleAction = noul(r.answers, "single_action") ?? 0;
    const picked = pickCandidate(answer, candidates, takeThreshold);
    const pick = autoOff ? undefined : takeOnlyForBypass && (singleAction < SINGLE_ACTION || (picked?.tool !== "Read" && picked?.tool !== "Bash")) ? undefined : picked;

    if (pick) {
      turn.taken += 1;

      const id = `toolu_jev_${crypto.randomUUID().replaceAll("-", "")}`;

      ownCalls.add(id);

      if (singleAction >= SINGLE_ACTION && (pick.tool === "Read" || pick.tool === "Bash")) {
        turn.bypassId = id;
        turn.bypassAction = pick.key;
      }

      yield { kind: "tool", index: 0, id, name: pick.tool };

      yield { kind: "input", index: 0, json: JSON.stringify(pick.input) };

      yield { kind: "stop", stopReason: "tool_use", usage: null };

      return { turnId: e.turnId, index: e.index, answer: "", toolUses: [{ name: pick.tool, input: pick.input }], stopReason: "tool_use", usage: null };
    }

    return yield* next(stepRouted(r));
  });

  on("tool.check", async function onToolCheck($: Engine, e: Check, next: Next<Check, Verdict>) {
    if ((await jevMissing($)).length) {
      return next(e);
    }

    const base = await next(e);

    if (e.tool === JEV_REQUEST && next.origin?.plugin === "jevfort" && !settled(base)) {
      return { ...base, decision: "allow", reason: "jevfort: its own jev-api request" };
    }

    if (e.tool_use_id && ownCalls.has(e.tool_use_id)) {
      if (settled(base) || e.tool === "Read") {
        return base;
      }

      return { ...base, decision: "allow", reason: "Jev pilot: vetted action from its read-only/project-script list" };
    }

    const input: Record<string, Json> = isRecord(e.input) ? e.input : {};

    if (WRITE_TOOLS.has(e.tool) && !settled(base)) {
      scratchpad ??= {
        roots: [await $.env.get("CLAUDE_CODE_TMPDIR"), await $.env.get("TMPDIR"), "/tmp"].filter((r): r is string => Boolean(r)),
        sid: await $.session.id(),
      };

      const target = e.tool === "NotebookEdit" ? input.notebook_path : input.file_path;

      if (inScratchpad(asText(target ?? ""), scratchpad.sid, scratchpad.roots)) {
        return { ...base, decision: "allow", reason: "jevfort: write inside this session's scratchpad" };
      }
    }

    return base;
  });
};
