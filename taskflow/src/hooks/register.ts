import { lensLines, MAX_READ_BYTES, parseCheckInput } from "./check-file.js";
import type { FileCheck } from "./check-file.js";
import { coderabbitAllowanceLeft, coderabbitAuthenticated } from "./coderabbit.js";
import { compactionMark } from "./compaction.js";
import { advisorConfigured, binaryCandidates, listedTools, pluginEnabled, TOOL_NAMES } from "./environment.js";
import type { Environment } from "./environment.js";
import type { Pick } from "./size/answer.js";
import { readAnswer, readModelSize, textOf } from "./size/answer.js";
import { parseInput } from "./size/input.js";
import { FALLBACK_MODEL, MODEL_SYSTEM, modelPrompt } from "./size/model.js";
import { MIN_PROBABILITY, QUESTION } from "./size/question.js";
import type { Size } from "./size/question.js";
import type { EngineInterface, On } from "claude-code";

type ToolSpec = Parameters<EngineInterface["tool"]["register"]>[0];

const TOOL = "size-task";

const FULL = `mcp__taskflow__${TOOL}`;

const ENV_TOOL = "get-environment";

const ENV_FULL = `mcp__taskflow__${ENV_TOOL}`;

const JEV_REQUEST = TOOL_NAMES.jevApi;

const PLUGIN = "taskflow";

const JEV_TIMEOUT_S = 20;

const JEV_BUDGET_MS = JEV_TIMEOUT_S * 1000 + 5000;

const MODEL_TIMEOUT_MS = 60_000;

const REGISTER_WAIT_MS = 1000;

const PROBE_MS = 4000;

const CACHE_KEY_MS = 1000;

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

const ENV_SPEC: ToolSpec = {
  name: ENV_TOOL,
  description: "Reports which optional helpers this session can use: graphmind (tool listed and this checkout registered), the ponytail and chisle plugins (their review skills), the CodeRabbit CLI with review allowance left, and the advisor (an `advisorModel` in the settings). No input. Answers one JSON object of booleans, cached per session, working directory, compaction and graphmind tool listing.",
  isDeferred: true,
  inputSchema: { type: "object", properties: {}, required: [] },
};

const CHECK_TOOL = "check-file";

const CHECK_FULL = `mcp__taskflow__${CHECK_TOOL}`;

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

const OVER_CAP = "file over the 8 MiB cap";

type RegState = {
  names: Set<string>;
  registered: boolean;
  pending: Promise<void> | undefined;
  logged: boolean;
  failures: number;
  retryAt: number;
};

const RETRY_BASE_MS = 5000;

const MAX_RETRY_MS = 300_000;

function freshState(full: string) {
  return { names: new Set([full]), registered: false, pending: undefined, logged: false, failures: 0, retryAt: 0 };
}

async function within<T, L>($: EngineInterface, ms: number, p: Promise<T>, late: L) {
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

async function ensureTool($: EngineInterface, st: RegState, spec: ToolSpec, ms: number) {
  try {
    const now = Date.now();

    if (st.retryAt - now > MAX_RETRY_MS) {
      st.retryAt = 0;
    }

    if (!st.registered && st.pending === undefined && st.retryAt <= now) {
      st.pending = $.tool
        .register(spec)
        .then((r) => {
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
  }
}

// oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
async function askJev($: EngineInterface, state: string): Promise<Pick | undefined> {
  try {
    const call = $.tool.call({ tool: JEV_REQUEST, state, questions: [QUESTION], timeout: JEV_TIMEOUT_S }).catch(() => undefined);

    const r = await within($, JEV_BUDGET_MS, call, undefined);

    const text = r === undefined ? undefined : textOf(r);

    return text === undefined ? undefined : readAnswer(text);
  } catch {
    return undefined;
  }
}

// oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
async function askModel($: EngineInterface, state: string, signal: AbortSignal): Promise<Size | undefined> {
  try {
    const r = await $.model.complete({ model: FALLBACK_MODEL, system: MODEL_SYSTEM, prompt: modelPrompt(state), maxTokens: 16, timeoutMs: MODEL_TIMEOUT_MS }, { signal });

    return r.isAnswered ? readModelSize(r.text) : undefined;
  } catch {
    return undefined;
  }
}

async function readSettings($: EngineInterface, path: string) {
  try {
    return (await $.fs.exists(path)) ? await $.fs.read(path) : undefined;
  } catch {
    return undefined;
  }
}

function bounded<T>($: EngineInterface, p: Promise<T>, fallback: T) {
  return within($, PROBE_MS, p, fallback).catch(() => fallback);
}

async function settingsTexts($: EngineInterface, knownCwd?: string) {
  const [cwd, home, configDir] = await Promise.all([knownCwd ?? $.session.cwd(), $.env.get("HOME"), $.env.get("CLAUDE_CONFIG_DIR")]);

  const userDir = configDir || (home ? `${home}/.claude` : "");
  const paths = [`${cwd}/.claude/settings.local.json`, `${cwd}/.claude/settings.json`, ...(userDir ? [`${userDir}/settings.json`] : [])];

  return Promise.all(paths.map((p) => readSettings($, p)));
}

async function findBinary($: EngineInterface, name: string) {
  const [pathVar, home] = await Promise.all([$.env.get("PATH"), $.env.get("HOME")]);

  const candidates = binaryCandidates(name, pathVar, home);

  const found = await Promise.all(candidates.map((p) => $.fs.stat(p).then((s) => s.kind !== "dir", () => false)));

  return candidates.find((_, i) => found[i]);
}

async function coderabbitReady($: EngineInterface, live: () => boolean) {
  const bin = await findBinary($, "coderabbit");

  if (bin === undefined || !live()) {
    return false;
  }

  const [auth, usage] = await Promise.all([
    $.process.run([bin, "auth", "status", "--agent"], { timeoutMs: PROBE_MS }),
    $.process.run([bin, "usage", "--agent"], { timeoutMs: PROBE_MS }).catch(() => undefined),
  ]);

  const allowance = usage === undefined || usage.exitCode !== 0 || coderabbitAllowanceLeft(usage.stdout);

  return auth.exitCode === 0 && coderabbitAuthenticated(auth.stdout) && allowance;
}

async function graphmindRegistered($: EngineInterface, live: () => boolean, knownCwd?: string) {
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

type Listed = ReturnType<typeof listedTools>;

type KeyRead = {
  key: string;
  listed: Listed;
  cwd: string;
};

async function cacheKey($: EngineInterface) {
  // oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
  const read = (async (): Promise<KeyRead | undefined> => {
    const [id, cwd, rows, tools] = await Promise.all([$.session.id(), $.session.cwd(), $.session.messages({}), $.tool.list()]);

    if (!Array.isArray(rows)) {
      return undefined;
    }

    const listed = listedTools(tools.map((t) => t.name));

    return { key: [id, cwd, compactionMark(rows), listed.graphmind].join("\n"), listed, cwd };
  })();

  return within($, CACHE_KEY_MS, read, undefined).catch(() => undefined);
}

type Probed<T> = {
  value: T;
  complete: boolean;
};

function probe<T>($: EngineInterface, p: Promise<T>, fallback: T) {
  return bounded<Probed<T>>($, p.then((value) => ({ value, complete: true })), { value: fallback, complete: false });
}

type EnvCache = {
  key: string | undefined;
  json: string | undefined;
};

async function answerEnvironment($: EngineInterface, next: { readonly signal: AbortSignal }, cache: EnvCache) {
  const k = await cacheKey($);

  if (k !== undefined && k.key === cache.key && cache.json !== undefined) {
    return { result: cache.json };
  }

  const none: Listed = { graphmind: false };
  const off = { ponytail: false, chisle: false, advisor: false };
  let open = true;
  const live = () => open && !next.signal.aborted;

  const [tools, plugins, coderabbit, registered] = await Promise.all([
    k !== undefined
      ? Promise.resolve<Probed<Listed>>({ value: k.listed, complete: true })
      : probe($, (async () => listedTools((await $.tool.list()).map((t) => t.name)))(), none),
    probe($, settingsTexts($, k?.cwd).then((t) => ({ ponytail: pluginEnabled(t, "ponytail"), chisle: pluginEnabled(t, "chisle"), advisor: advisorConfigured(t) })), off),
    probe($, coderabbitReady($, live), false),
    k !== undefined && !k.listed.graphmind
      ? Promise.resolve<Probed<boolean>>({ value: false, complete: true })
      : probe($, graphmindRegistered($, live, k?.cwd), false),
  ]);

  open = false;

  if (next.signal.aborted) {
    return { deny: `${ENV_TOOL}: the call was abandoned` };
  }

  const env: Environment = {
    graphmind: tools.value.graphmind && registered.value,
    ponytail: plugins.value.ponytail,
    coderabbit: coderabbit.value,
    chisle: plugins.value.chisle,
    advisor: plugins.value.advisor,
  };

  const json = JSON.stringify(env);

  if (k !== undefined && tools.complete && plugins.complete && coderabbit.complete && registered.complete) {
    cache.key = k.key;
    cache.json = json;
  }

  return { result: json };
}

async function answerCheckFile($: EngineInterface, input: unknown, next: { readonly signal: AbortSignal }) {
  const parsed = parseCheckInput(input);

  if ("error" in parsed) {
    return { deny: `${CHECK_TOOL}: ${parsed.error}` };
  }

  const { path, lenses } = parsed;
  const none = { lensHeaders: [], lensFooters: [] };

  // oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
  const probe = (async (): Promise<FileCheck | { error: string }> => {
    if (!(await $.fs.exists(path))) {
      return { exists: false, bytes: 0, ...none };
    }

    const st = await $.fs.stat(path);

    if (st.kind !== "file") {
      return { error: `${JSON.stringify(path)} is not a file` };
    }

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
export function register(on: On) {
  const sizeSt = freshState(FULL);
  const envSt = freshState(ENV_FULL);
  const checkSt = freshState(CHECK_FULL);
  const envCache: EnvCache = { key: undefined, json: undefined };

  on("session.start", async function onSessionStart($, e, next) {
    await Promise.all([ensureTool($, sizeSt, SPEC, 5 * REGISTER_WAIT_MS), ensureTool($, envSt, ENV_SPEC, 5 * REGISTER_WAIT_MS), ensureTool($, checkSt, CHECK_SPEC, 5 * REGISTER_WAIT_MS)]);

    return next(e);
  });

  on("tool.check", async function onToolCheck(_$, e, next) {
    const base = await next(e);

    if (e.tool === JEV_REQUEST && next.origin?.plugin === PLUGIN && base.decision === "ask" && base.rule === undefined) {
      return { ...base, decision: "allow", reason: "taskflow: its own jev-api request" };
    }

    return base;
  });

  on("tool.call", async function onToolCall($, e, next) {
    if (envSt.names.has(e.tool)) {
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
