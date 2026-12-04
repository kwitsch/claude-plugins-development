/**
 * Claude Code function-hooks module of taskflow: registers the tools `size-task` (`mcp__taskflow__size-task`), which
 * bundles the size step of `build-task`, `get-environment` (`mcp__taskflow__get-environment`), which reports the
 * optional helpers review-task can use, and `check-file` (`mcp__taskflow__check-file`), which reports metadata of one
 * file for the pipeline's file checks. size-task input: the task text and optional subsystem lines; output: the size
 * letter (`S`, `M`, `L`, `XL`) first, then where it came from. get-environment: no input; output: one JSON object of
 * the six booleans `jevApi`, `graphmind`, `ponytail`, `coderabbit`, `chisle`, `advisor`. check-file input: an absolute `path` and
 * optional `lenses`; output: one JSON object `{exists, bytes, lensHeaders, lensFooters}`: existence, size and lens names
 * taken from the file (any absolute path), no other file content.
 *
 * @remarks
 * size-task order: jev-api's `request` tool (the calibrated `choice` question, taken at `probabilities[choice] >= 0.5`),
 * then a plain model call with the same descriptions, then jev-api's unsure answer after all; a refusal only when
 * nothing answered. get-environment runs its probes (tool list, `enabledPlugins` settings, CodeRabbit CLI,
 * `graphmind which`) in parallel, each bounded by {@link PROBE_MS} and failing to `false`. Its answer is cached in
 * module memory under a key read within {@link CACHE_KEY_MS} from the session id, the cwd, the compaction mark and the
 * jev-api/graphmind listing; the cache drops on a new session id (`/clear`, `/resume`), a new compaction summary
 * (`/compact`, auto-compact), a cwd change, a changed jev-api/graphmind listing and a module reload
 * (`/reload-plugins`); a fallback or abandoned answer is never cached. check-file runs one probe
 * (exists, stat, read) bounded by {@link PROBE_MS}; `bytes` is the stat size, checked against the 8 MiB cap before any
 * read, and the file is read only for `lenses: true`; a stat without a finite size is refused. All three tools run without a
 * permission check. A tool call registers only its own tool. No engine type import: `types.ts` types the used `$`
 * members structurally. Only this file uses `$`; the size wording, threshold and answer reading (`size.ts`), the
 * environment rules (`environment.ts`) and the file-check input and lens lines (`check-file.ts`) are pure.
 * Built to `plugin/hooks/register.js` (compressed, never mangled).
 *
 * @packageDocumentation
 */

import { lensLines, MAX_READ_BYTES, parseCheckInput } from "./check-file.js";
import type { FileCheck } from "./check-file.js";
import { advisorConfigured, binaryCandidates, coderabbitAllowanceLeft, coderabbitAuthenticated, compactionMark, listedTools, pluginEnabled, TOOL_NAMES } from "./environment.js";
import type { Environment } from "./environment.js";
import { FALLBACK_MODEL, MIN_PROBABILITY, MODEL_SYSTEM, modelPrompt, parseInput, QUESTION, readAnswer, readModelSize, textOf } from "./size.js";
import type { Pick, Size } from "./size.js";
import type { Engine, On } from "./types.js";

/** What `$.tool.register` gets for one tool. */
type ToolSpec = Parameters<Engine["tool"]["register"]>[0];

/** The bare tool name. */
const TOOL = "size-task";

/** The full name the engine gives the tool. */
const FULL = `mcp__taskflow__${TOOL}`;

/** The bare name of the environment tool. */
const ENV_TOOL = "get-environment";

/** The full name the engine gives the environment tool. */
const ENV_FULL = `mcp__taskflow__${ENV_TOOL}`;

/** jev-api's tool. */
const JEV_REQUEST = TOOL_NAMES.jevApi;

/** jev-api's own timeout for the request, in seconds. */
const JEV_TIMEOUT_S = 20;

/** How long the tool waits for jev-api (ms): its own timeout plus a margin; `$.tool.call` has no signal. */
const JEV_BUDGET_MS = JEV_TIMEOUT_S * 1000 + 5000;

/** How long the plain model call may take (ms). */
const MODEL_TIMEOUT_MS = 60_000;

/** How long a tool call waits for the registration (ms); `session.start` waits five times as long. */
const REGISTER_WAIT_MS = 1000;

/** How long each environment probe may take (ms): with the registration wait the call stays under the 10,000 ms hook budget. */
const PROBE_MS = 4000;

/** How long the get-environment cache key read may take (ms): registration wait 1000 + key 1000 + probes 4000 stays under the 10,000 ms hook budget. */
const CACHE_KEY_MS = 1000;

/** What `$.tool.register` gets: the tool is deferred (found through ToolSearch). */
const SPEC: ToolSpec = {
  name: TOOL,
  description: "Sizes a software task as S, M, L or XL (for build-task's size step): give the task text and, optionally, one line per affected subsystem. Answers the letter first, then where it came from.",
  isDeferred: true,
  inputSchema: {
    type: "object",
    properties: { task: { type: "string", description: "The task text." }, subsystems: { type: "array", items: { type: "string" }, description: "Optional, one line per affected subsystem: '<name> - <focus>'." } },
    required: ["task"],
  },
};

/** What `$.tool.register` gets for the environment tool: deferred, no input. */
const ENV_SPEC: ToolSpec = {
  name: ENV_TOOL,
  description: "Reports which optional helpers this session can use: jev-api request, graphmind (tool listed and this checkout registered), the ponytail and chisle plugins (their review skills), the CodeRabbit CLI with review allowance left, and the advisor (an `advisorModel` in the settings). No input. Answers one JSON object of booleans, cached per session, working directory, compaction and tool listing.",
  isDeferred: true,
  inputSchema: { type: "object", properties: {}, required: [] },
};

/** The bare name of the file-check tool. */
const CHECK_TOOL = "check-file";

/** The full name the engine gives the file-check tool. */
const CHECK_FULL = `mcp__taskflow__${CHECK_TOOL}`;

/** What `$.tool.register` gets for the file-check tool: deferred, `path` required. */
const CHECK_SPEC: ToolSpec = {
  name: CHECK_TOOL,
  description: "Reports metadata of one file for taskflow's pipeline checks: whether it exists, its size in bytes and, with lenses: true, the names of its '## Lens: <name>' headers and '_End of lens: <name>_' footers, taken from the file's text. Works for any absolute path.",
  isDeferred: true,
  inputSchema: {
    type: "object",
    properties: { path: { type: "string", description: "Absolute file path." }, lenses: { type: "boolean", description: "Also list lens header and footer names." } },
    required: ["path"],
  },
};

/** The refusal reason for a file over the size cap when lenses are asked for. */
const OVER_CAP = "file over the 8 MiB cap";

/** The registration state of one tool of one module instance. */
type RegState = {
  /** The full names this module answers. */
  names: Set<string>;
  /** Whether the tool is registered. */
  registered: boolean;
  /** The registration under way. */
  pending: Promise<void> | undefined;
  /** Whether a failed registration was logged already. */
  logged: boolean;
  /** Failed attempts since the last success. */
  failures: number;
  /** When a failed registration may be tried again (ms since epoch). */
  retryAt: number;
};

/** The delay before the second retry of a refused registration (ms); it doubles for every further one, up to {@link MAX_RETRY_MS}. The first retry is immediate (the session may only have been unbound). */
const RETRY_BASE_MS = 5000;

/** The longest a failed registration waits for its next try (ms). */
const MAX_RETRY_MS = 300_000;

/**
 * A fresh registration state.
 *
 * @param full - The full name the tool has until the engine answers another one.
 * @returns The state.
 */
function freshState(full: string): RegState {
  return { names: new Set([full]), registered: false, pending: undefined, logged: false, failures: 0, retryAt: 0 };
}

/**
 * Waits for `p` at most `ms`; the timer is cancelled either way.
 *
 * @param $ - The engine.
 * @param ms - The longest wait.
 * @param p - What to wait for.
 * @param late - What the wait resolves to when the time is up.
 * @returns What `p` resolved to, or `late`.
 */
async function within<T, L>($: Engine, ms: number, p: Promise<T>, late: L): Promise<T | L> {
  let timer: { cancel(): void } | undefined;

  try {
    return await Promise.race([
      p,
      new Promise<L>((resolve) => {
        timer = $.clock.after(ms, () => resolve(late));
      }),
    ]);
  } finally {
    timer?.cancel();
  }
}

/**
 * Starts the registration when the tool is missing and none is under way, then waits for it at most `ms`. Never
 * rejects (not even when the engine refuses the clock): a failed registration is tried again by the next hook.
 *
 * @param $ - The engine.
 * @param st - The tool's registration state.
 * @param spec - What `$.tool.register` gets.
 * @param ms - The longest wait.
 */
async function ensureTool($: Engine, st: RegState, spec: ToolSpec, ms: number): Promise<void> {
  try {
    const now = Date.now();

    // A retry time further ahead than any back-off means the wall clock stepped back: try again at once.
    if (st.retryAt - now > MAX_RETRY_MS) {
      st.retryAt = 0;
    }

    if (!st.registered && st.pending === undefined && st.retryAt <= now) {
      st.pending = $.tool
        .register(spec)
        .then((r) => {
          // Only a mcp__<plugin>__<name> name: a hook above answering anything else must not make this hook claim another tool.
          if (typeof r?.tool === "string" && r.tool.startsWith("mcp__") && r.tool.endsWith(`__${spec.name}`)) {
            st.names.add(r.tool);
          }

          st.registered = true;
          st.failures = 0;
        })
        .catch((error: unknown) => {
          const n = ++st.failures;

          st.retryAt = Date.now() + (n === 1 ? 0 : Math.min(MAX_RETRY_MS, RETRY_BASE_MS * 2 ** (n - 2)));

          if (st.logged) {
            return;
          }

          st.logged = true;

          // oxlint-disable-next-line landmines/no-silent-catch -- a failed log line must not fail the hook
          void Promise.resolve($.ui.log(`registering ${spec.name} failed: ${error instanceof Error ? error.message : String(error)}`)).catch(() => undefined);
        })
        .finally(() => {
          st.pending = undefined;
        });
    }

    if (st.pending !== undefined) {
      await within($, ms, st.pending, undefined);
    }
  } catch {
    // best effort: the hook goes on
  }
}

/**
 * Asks jev-api's `request` tool the size question.
 *
 * @param $ - The engine.
 * @param state - The task text and subsystem lines.
 * @returns The answer's choice and probability, or undefined when jev-api is missing, failed, timed out or answered something else.
 */
async function askJev($: Engine, state: string): Promise<Pick | undefined> {
  try {
    const call = $.tool.call({ tool: JEV_REQUEST, state, questions: [QUESTION], timeout: JEV_TIMEOUT_S }).catch(() => undefined);

    const r = await within($, JEV_BUDGET_MS, call, undefined);

    const text = r === undefined ? undefined : textOf(r);

    return text === undefined ? undefined : readAnswer(text);
  } catch {
    // a refused clock or call: no jev-api answer, the model fallback goes on
    return undefined;
  }
}

/**
 * Asks a plain model the size question.
 *
 * @param $ - The engine.
 * @param state - The task text and subsystem lines.
 * @param signal - Aborts when the call is abandoned.
 * @returns The size, or undefined when the model did not answer with one.
 */
async function askModel($: Engine, state: string, signal: AbortSignal): Promise<Size | undefined> {
  try {
    const r = await $.model.complete({ model: FALLBACK_MODEL, system: MODEL_SYSTEM, prompt: modelPrompt(state), maxTokens: 16, timeoutMs: MODEL_TIMEOUT_MS }, { signal });

    return r.isAnswered ? readModelSize(r.text) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Reads one settings file.
 *
 * @param $ - The engine.
 * @param path - The file.
 * @returns Its text, `undefined` when it is missing or unreadable.
 */
async function readSettings($: Engine, path: string): Promise<string | undefined> {
  try {
    return (await $.fs.exists(path)) ? await $.fs.read(path) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Bounds one environment probe: `fallback` when it rejects or takes longer than {@link PROBE_MS}.
 *
 * @param $ - The engine.
 * @param p - The probe.
 * @param fallback - The answer when the probe fails.
 * @returns The probe's answer, or `fallback`.
 */
function bounded<T>($: Engine, p: Promise<T>, fallback: T): Promise<T> {
  return within($, PROBE_MS, p, fallback).catch(() => fallback);
}

/**
 * The settings texts that decide `enabledPlugins`, most specific first: local and project settings at the session cwd,
 * then the user settings (`CLAUDE_CONFIG_DIR`, else `~/.claude`). Read once per call for every plugin flag.
 *
 * @param $ - The engine.
 * @param knownCwd - The cwd the cache key was read with; read again only when absent.
 * @returns One text per file, `undefined` for a missing or unreadable one.
 */
async function settingsTexts($: Engine, knownCwd?: string): Promise<Array<string | undefined>> {
  const [cwd, home, configDir] = await Promise.all([knownCwd ?? $.session.cwd(), $.env.get("HOME"), $.env.get("CLAUDE_CONFIG_DIR")]);

  const userDir = configDir || (home ? `${home}/.claude` : "");
  // shortcut: session cwd only, not its git root, and no --plugin-dir plugins; widen when a run misses an enabled ponytail or chisle
  const paths = [`${cwd}/.claude/settings.local.json`, `${cwd}/.claude/settings.json`, ...(userDir ? [`${userDir}/settings.json`] : [])];

  return Promise.all(paths.map((p) => readSettings($, p)));
}

/**
 * Finds an installed binary: the first of {@link binaryCandidates} that stats as anything but a directory.
 *
 * @param $ - The engine.
 * @param name - The binary name.
 * @returns Its path, or `undefined` when none is found.
 */
async function findBinary($: Engine, name: string): Promise<string | undefined> {
  const [pathVar, home] = await Promise.all([$.env.get("PATH"), $.env.get("HOME")]);

  const candidates = binaryCandidates(name, pathVar, home);

  // shortcut: any non-directory counts (a symlinked install, e.g. Homebrew's, may not stat as a plain file); the run that follows proves it executes.
  const found = await Promise.all(candidates.map((p) => $.fs.stat(p).then((s) => s.kind !== "dir", () => false)));

  return candidates.find((_, i) => found[i]);
}

/**
 * Whether the CodeRabbit CLI can review: installed, authenticated and with review allowance left as far as it says.
 *
 * @param $ - The engine.
 * @param live - Whether the hook is still answering; nothing is spawned once it is false (an out-of-frame run is not permission-checked).
 * @returns True when all three hold; no binary, or a hook that has answered, means false.
 */
async function coderabbitReady($: Engine, live: () => boolean): Promise<boolean> {
  const bin = await findBinary($, "coderabbit");

  if (bin === undefined || !live()) {
    return false;
  }

  const [auth, usage] = await Promise.all([
    $.process.run([bin, "auth", "status", "--agent"], { timeoutMs: PROBE_MS }),
    $.process.run([bin, "usage", "--agent"], { timeoutMs: PROBE_MS }).catch(() => undefined),
  ]);

  // shortcut: unknown allowance counts as available; the review job reports a refusal as skipped
  const allowance = usage === undefined || usage.exitCode !== 0 || coderabbitAllowanceLeft(usage.stdout);

  return auth.exitCode === 0 && coderabbitAuthenticated(auth.stdout) && allowance;
}

/**
 * Whether the session cwd is a checkout registered with graphmind: `graphmind which` exits 0 there.
 *
 * @param $ - The engine.
 * @param live - Whether the hook is still answering; nothing is spawned once it is false (an out-of-frame run is not permission-checked).
 * @param knownCwd - The cwd the cache key was read with; read again only when absent.
 * @returns True on exit 0; no binary, or a hook that has answered, means false and nothing runs.
 */
async function graphmindRegistered($: Engine, live: () => boolean, knownCwd?: string): Promise<boolean> {
  const bin = await findBinary($, "graphmind");

  if (bin === undefined) {
    return false;
  }

  const cwd = knownCwd ?? await $.session.cwd();

  if (!live()) {
    return false;
  }

  return (await $.process.run([bin, "which"], { cwd, timeoutMs: PROBE_MS })).exitCode === 0;
}

/** The flags the tool listing decides (`jevApi`, `graphmind`). */
type Listed = ReturnType<typeof listedTools>;

/** One call's cache key and the listing read with it. */
type KeyRead = {
  /** Session id, cwd, compaction mark and the two listing flags, one per line. */
  key: string;
  /** The listing flags, reused as the tool-list probe. */
  listed: Listed;
  /** The cwd in the key; the probes use it so an answer is never cached under another directory's key. */
  cwd: string;
};

/**
 * Reads the get-environment cache key: `$.session.id()`, `$.session.cwd()`, the compaction mark of
 * `$.session.messages({})` and the jev-api/graphmind listing of `$.tool.list()`, bounded by {@link CACHE_KEY_MS}.
 *
 * @param $ - The engine.
 * @returns The key and the listing, or `undefined` when a read was refused, threw or took too long (no caching for this call).
 */
async function cacheKey($: Engine): Promise<KeyRead | undefined> {
  // An async wrapper, so a synchronous throw of a `$` call becomes a rejection that the catch turns into no key.
  const read = (async (): Promise<KeyRead> => {
    const [id, cwd, rows, tools] = await Promise.all([$.session.id(), $.session.cwd(), $.session.messages({}), $.tool.list()]);

    const listed = listedTools(tools.map((t) => t.name));

    return { key: [id, cwd, compactionMark(rows), listed.jevApi, listed.graphmind].join("\n"), listed, cwd };
  })();

  return within($, CACHE_KEY_MS, read, undefined).catch(() => undefined);
}

/** One bounded probe's answer and whether the probe itself gave it. */
type Probed<T> = {
  /** The answer, or the fallback. */
  value: T;
  /** False when the fallback stands in (timeout or rejection). */
  complete: boolean;
};

/**
 * Bounds one environment probe like {@link bounded} and says whether the answer is the probe's own.
 *
 * @typeParam T - The probe's answer type.
 * @param $ - The engine.
 * @param p - The probe.
 * @param fallback - The answer when the probe fails or times out.
 * @returns The answer, with `complete: false` for the fallback.
 */
function probe<T>($: Engine, p: Promise<T>, fallback: T): Promise<Probed<T>> {
  return bounded<Probed<T>>($, p.then((value) => ({ value, complete: true })), { value: fallback, complete: false });
}

/**
 * The get-environment cache of one module instance: the last complete answer and its key. Drop points (each changes
 * the key or the instance): a new session id (`/clear`, in-process `/resume`), a new compaction summary (`/compact`,
 * auto-compact), a cwd change (EnterWorktree, an isolated subagent), a changed jev-api/graphmind listing (an MCP server
 * that connects late), a module reload (`/reload-plugins` loads a fresh vm context).
 */
type EnvCache = {
  /** The key of the cached answer. */
  key: string | undefined;
  /** The cached answer's JSON. */
  json: string | undefined;
};

/**
 * Answers `get-environment`: the cached JSON on a key hit; otherwise every probe in parallel, each failing to `false`,
 * and the answer is cached only when the key read succeeded and every probe completed.
 *
 * @param $ - The engine.
 * @param next - The rest of the chain; only its abort signal is read.
 * @param cache - The module's cache; written only for a complete, not abandoned answer.
 * @returns The flags as JSON, or a refusal when the call was abandoned.
 */
async function answerEnvironment($: Engine, next: { readonly signal: AbortSignal }, cache: EnvCache): Promise<{ result: string } | { deny: string }> {
  const k = await cacheKey($);

  if (k !== undefined && k.key === cache.key && cache.json !== undefined) {
    return { result: cache.json };
  }

  const none: Listed = { jevApi: false, graphmind: false };
  const off = { ponytail: false, chisle: false, advisor: false };
  // Closed once the probes are settled or the call is abandoned: a probe that outlives its bound must not spawn.
  let open = true;
  const live = (): boolean => open && !next.signal.aborted;

  const [tools, plugins, coderabbit, registered] = await Promise.all([
    k !== undefined
      ? Promise.resolve<Probed<Listed>>({ value: k.listed, complete: true })
      // An async wrapper, so a synchronous throw of `$.tool.list` becomes a rejection that `probe` turns into `none`.
      : probe($, (async () => listedTools((await $.tool.list()).map((t) => t.name)))(), none),
    probe($, settingsTexts($, k?.cwd).then((t) => ({ ponytail: pluginEnabled(t, "ponytail"), chisle: pluginEnabled(t, "chisle"), advisor: advisorConfigured(t) })), off),
    probe($, coderabbitReady($, live), false),
    // The which result is irrelevant when graphmind's search tool is not listed: spawn nothing.
    k !== undefined && !k.listed.graphmind
      ? Promise.resolve<Probed<boolean>>({ value: false, complete: true })
      : probe($, graphmindRegistered($, live, k?.cwd), false),
  ]);

  open = false;

  if (next.signal.aborted) {
    return { deny: `${ENV_TOOL}: the call was abandoned` };
  }

  const env: Environment = {
    jevApi: tools.value.jevApi,
    graphmind: tools.value.graphmind && registered.value,
    ponytail: plugins.value.ponytail,
    coderabbit: coderabbit.value,
    chisle: plugins.value.chisle,
    advisor: plugins.value.advisor,
  };

  const json = JSON.stringify(env);

  // A fallback answer is never cached: the next call probes again.
  if (k !== undefined && tools.complete && plugins.complete && coderabbit.complete && registered.complete) {
    cache.key = k.key;
    cache.json = json;
  }

  return { result: json };
}

/**
 * Answers `check-file`: validates the input, then runs one probe bounded by {@link PROBE_MS}: exists, stat (kind and
 * size; the size cap comes before any read), and for `lenses: true` the read and lens lines.
 *
 * @param $ - The engine.
 * @param input - The `tool.call` event, read as the tool input.
 * @param next - The rest of the chain; only its abort signal is read.
 * @returns The {@link FileCheck} as JSON, or a refusal naming the reason.
 */
async function answerCheckFile($: Engine, input: Record<string, unknown>, next: { readonly signal: AbortSignal }): Promise<{ result: string } | { deny: string }> {
  const parsed = parseCheckInput(input);

  if ("error" in parsed) {
    return { deny: `${CHECK_TOOL}: ${parsed.error}` };
  }

  const { path, lenses } = parsed;
  const none = { lensHeaders: [], lensFooters: [] };

  // The .catch turns a rejection into an error answer, so one that arrives after the timeout is never unhandled.
  const probe = (async (): Promise<FileCheck | { error: string }> => {
    if (!(await $.fs.exists(path))) {
      return { exists: false, bytes: 0, ...none };
    }

    const st = await $.fs.stat(path);

    if (st.kind !== "file") {
      return { error: `${JSON.stringify(path)} is not a file` };
    }

    // The engine may omit the size at runtime; without a finite number nothing is read (the cap comes before any read).
    const size: unknown = st.size;

    if (typeof size !== "number" || !Number.isFinite(size)) {
      return { error: "file size unknown" };
    }

    if (!lenses) {
      return { exists: true, bytes: size, ...none };
    }

    if (size > MAX_READ_BYTES) {
      return { error: OVER_CAP };
    }

    return { exists: true, bytes: size, ...lensLines(await $.fs.read(path)) };
  })().catch((error: unknown) => ({ error: error instanceof Error ? error.message : String(error) }));

  const r = await within($, PROBE_MS, probe, undefined);

  if (next.signal.aborted) {
    return { deny: `${CHECK_TOOL}: the call was abandoned` };
  }

  if (r === undefined) {
    return { deny: `${CHECK_TOOL}: the file check timed out` };
  }

  if ("error" in r) {
    return { deny: `${CHECK_TOOL}: ${r.error}` };
  }

  return { result: JSON.stringify(r) };
}

/**
 * Registers the module's hooks.
 *
 * @param on - The engine's hook registrar.
 */
export function register(on: On): void {
  const sizeSt = freshState(FULL);
  const envSt = freshState(ENV_FULL);
  const checkSt = freshState(CHECK_FULL);
  /** The get-environment answer cache of this module instance (a reload gets a fresh one). */
  const envCache: EnvCache = { key: undefined, json: undefined };

  on("session.start", async function onSessionStart($, e, next) {
    // All three registrations start before any is awaited, size-task's first.
    await Promise.all([ensureTool($, sizeSt, SPEC, 5 * REGISTER_WAIT_MS), ensureTool($, envSt, ENV_SPEC, 5 * REGISTER_WAIT_MS), ensureTool($, checkSt, CHECK_SPEC, 5 * REGISTER_WAIT_MS)]);

    return next(e);
  });

  on("tool.call", async function onToolCall($, e, next) {
    if (envSt.names.has(e.tool)) {
      // Answered on every path, a throw too: a registered tool that no hook answers fails.
      try {
        if (!envSt.registered) {
          await ensureTool($, envSt, ENV_SPEC, REGISTER_WAIT_MS);
        }

        return await answerEnvironment($, next, envCache);
      } catch (error) {
        return { deny: `${ENV_TOOL}: ${error instanceof Error ? error.message : String(error)}` };
      }
    }

    if (checkSt.names.has(e.tool)) {
      // Answered on every path, a throw too: a registered tool that no hook answers fails.
      try {
        if (!checkSt.registered) {
          await ensureTool($, checkSt, CHECK_SPEC, REGISTER_WAIT_MS);
        }

        return await answerCheckFile($, e, next);
      } catch (error) {
        return { deny: `${CHECK_TOOL}: ${error instanceof Error ? error.message : String(error)}` };
      }
    }

    if (!sizeSt.names.has(e.tool)) {
      return next(e);
    }

    // Answered on every path, a throw too: a registered tool that no hook answers fails.
    try {
      if (!sizeSt.registered) {
        await ensureTool($, sizeSt, SPEC, REGISTER_WAIT_MS);
      }

      const state = parseInput(e);

      if (typeof state !== "string") {
        return { deny: `${TOOL}: ${state.error}` };
      }

      const abandoned = { deny: `${TOOL}: the call was abandoned` };

      if (next.signal.aborted) {
        return abandoned;
      }

      const jev = await askJev($, state);

      const jevText = jev && `${jev.size} (jev-api, probability ${jev.probability.toFixed(2)}`;

      if (jev && jev.probability >= MIN_PROBABILITY) {
        return { result: `${jevText})` };
      }

      if (next.signal.aborted) {
        return abandoned;
      }

      const model = await askModel($, state, next.signal);

      if (model) {
        return { result: `${model} (model ${FALLBACK_MODEL}; ${jev ? `jev-api was unsure: ${jev.size} at probability ${jev.probability.toFixed(2)}` : "jev-api gave no answer"})` };
      }

      if (jevText) {
        return { result: `${jevText} below ${MIN_PROBABILITY}; the model call failed)` };
      }

      return { deny: `${TOOL}: neither jev-api nor the model gave a size` };
    } catch (error) {
      return { deny: `${TOOL}: ${error instanceof Error ? error.message : String(error)}` };
    }
  });
}
