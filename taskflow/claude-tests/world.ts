// The fake environment of taskflow's mod tests (register.test.ts): stubs answer every engine call of the mod (jev-api's
// tool, the plain model, tool list, session, files, CLIs) and record what it did. Only `claude-code/testing` is imported:
// `claude plugin test` runs the tests from a temp copy without `src/` or node_modules, so the few constants of `src/` the
// tests need are copied as literals (tests/world-drift.test.ts keeps them in sync, vitest only).
import { mock } from "claude-code/testing";
import type { On, TestApi } from "claude-code/testing";

export type { On };

/** The test's `$`. */
export type Runner = TestApi;

/** What jev-api's tool answers: a result text or a refusal. */
export type Jev = { result: string } | { deny: string };

/** What the plain model answers. */
export type Model = { value: { isAnswered: true; text: string; usage: Record<string, number> } } | { value: { isAnswered: false; reason: string } };

/** What one CLI run answers. */
export type Run = { exitCode: number; stdout: string };

/** One transcript row, as `$.session.messages` answers it. */
export type SessionMessage = { role: string; text: string };

/** The fake machine the environment probes and the file check look at. */
export type World = {
  /** Full tool names `$.tool.list()` reports. */
  tools?: Array<string>;
  /** Files `fs.exists`/`fs.read`/`fs.stat` know, path → text. */
  files?: Record<string, string>;
  /** Paths `fs.stat` reports as files (CLI candidates). */
  bins?: Array<string>;
  /** Paths `fs.exists` reports and `fs.stat` answers as directories. */
  dirs?: Array<string>;
  /** Stat sizes that override a file's UTF-8 byte length, path → size. */
  sizes?: Record<string, number>;
  /** `fs.read` never answers. */
  hangRead?: boolean;
  /** Environment variables (default `PATH=/usr/bin`, `HOME=/home/u`). */
  env?: Record<string, string>;
  /** What `coderabbit auth status --agent` answers; `"hang"` never answers. */
  auth?: Run | "hang";
  /** What `coderabbit usage --agent` answers (default exit 0, `{}`). */
  usage?: Run;
  /** What `graphmind which` answers (default exit 1); `"hang"` never answers. */
  which?: Run | "hang";
  /** The session id `$.session.id()` answers (default `s1`). */
  sessionId?: string;
  /** `$.session.id()` refuses. */
  refuseId?: boolean;
  /** The session cwd (default `/proj`). */
  cwd?: string;
  /** The main transcript rows `$.session.messages({})` answers (default none). */
  messages?: Array<SessionMessage>;
  /** `$.session.messages({})` answers only after this promise settles. */
  messagesGate?: Promise<void>;
  /** `fs.stat` of a path in `bins` answers only after this promise settles. */
  binGate?: Promise<void>;
  /** Every probe stub refuses. */
  refuse?: boolean;
};

/** The full name of the size tool. */
export const SIZE_TASK = "mcp__taskflow__size-task";
/** The full name of jev-api's tool. */
export const JEV_REQUEST = "mcp__jev-api__request";
/** The full name of the environment tool. */
export const GET_ENVIRONMENT = "mcp__taskflow__get-environment";
/** The full name of the file-check tool. */
export const CHECK_FILE = "mcp__taskflow__check-file";
/** graphmind's search tool, the listing half of the graphmind flag. */
export const GM_SEARCH = "mcp__graphmind__gm_search";
/** A graphmind binary on the default PATH. */
export const GM_BIN = "/usr/bin/graphmind";
/** A coderabbit binary on the default PATH. */
export const BIN = "/usr/bin/coderabbit";
/** The project settings file at the default cwd. */
export const PROJECT_SETTINGS = "/proj/.claude/settings.json";

/** Copy of `FALLBACK_MODEL` in src/hooks/size.ts. */
export const FALLBACK_MODEL = "claude-opus-5-5";
/** Copy of `MAX_READ_BYTES` in src/hooks/check-file.ts. */
export const MAX_READ_BYTES = 8 * 1024 * 1024;
/** Copy of `COMPACTION_PREFIX` in src/hooks/environment.ts. */
export const COMPACTION_PREFIX = "This session is being continued from a previous conversation that ran out of context.";
/** Copy of `SIZES` in src/hooks/size.ts. */
export const SIZES = ["S", "M", "L", "XL"];

/** The `session.start` input of a terminal session. */
export const START = { source: "startup", cwd: "/proj", surface: "terminal", isInteractive: true };
/** What get-environment answers in an empty world. */
export const ALL_FALSE = { jevApi: false, graphmind: false, ponytail: false, coderabbit: false, chisle: false, advisor: false };
/** `graphmind which` in a registered checkout: exit 0, the slug on stdout. */
export const WHICH_OK: Run = { exitCode: 0, stdout: "proj\n" };
/** `coderabbit auth status --agent` of an authenticated user. */
export const AUTH_OK: Run = { exitCode: 0, stdout: JSON.stringify({ authenticated: true }) };

/**
 * A plain model answer.
 *
 * @param text - The reply text.
 * @returns The `model.complete` stub answer.
 */
export const said = (text: string): Model => ({ value: { isAnswered: true, text, usage: { input_tokens: 1, output_tokens: 1 } } });
/** A failed model call. */
export const failed: Model = { value: { isAnswered: false, reason: "boom" } };

/**
 * jev-api's result text for one choice answer.
 *
 * @param choice - The option chosen.
 * @param probability - Its probability; the other three share the rest.
 * @returns The JSON array jev-api answers with.
 */
export function jevAnswer(choice: string, probability: number): string {
  const rest = (1 - probability) / 3;
  const probabilities = Object.fromEntries(SIZES.map((s) => [s, s === choice ? probability : rest]));

  return JSON.stringify([{ type: "choice", choice, confidence: probability / 2, probabilities }]);
}

/**
 * Stubs every `$` op the module uses; `jev` answers jev-api's tool, `model` the plain model call, `world` the probes and
 * the file check. One call per test, before the first `$` call.
 *
 * @param on - The test's `on`.
 * @param opts - What jev-api, the model and the machine answer.
 * @returns What the module did: the registered specs, jev-api and model calls, CLI runs, `fs` calls and the fake clock.
 */
export function setup(on: On, opts: { jev?: Jev; model?: Model; world?: World } = {}) {
  const specs: Array<Record<string, unknown>> = [];
  const jevCalls: Array<Record<string, unknown>> = [];
  const asked: Array<Record<string, unknown>> = [];
  const runs: Array<Array<string>> = [];
  /** The `init` of every `process.run`, in call order (same index as `runs`). */
  const inits: Array<unknown> = [];
  /** Every `fs.*` call as `<op> <path>`, in call order. */
  const fsCalls: Array<string> = [];
  const w = opts.world ?? {};
  const env: Record<string, string> = { PATH: "/usr/bin", HOME: "/home/u", ...w.env };
  const files = w.files ?? {};
  const dirs = w.dirs ?? [];
  const refused = { deny: "blocked" };
  const clock = mock.clock(on);

  on("tool.register", async (_$, e) => {
    specs.push(e);

    return { value: { tool: `mcp__taskflow__${String(e.name)}` } };
  });

  on("tool.call", (_$, e) => {
    if (e.tool !== JEV_REQUEST) {
      return { result: "other" };
    }

    jevCalls.push(e);

    return opts.jev ?? { deny: "request: not installed" };
  });

  // allow, not ask: a test's own $.tool.call passes tool.check first, and ask denies it (no user to ask)
  on("tool.check", () => ({ decision: "allow" }));

  on("model.complete", (_$, e) => {
    asked.push(e);

    return opts.model ?? failed;
  });

  on("ui.log", () => ({ value: undefined }));

  on("session.start", async (_$, e) => ({ cwd: e.cwd }));

  on("tool.list", () => (w.refuse ? refused : { value: (w.tools ?? []).map((name) => ({ name, description: "", mcp: true })) }));

  on("env.get", (_$, e) => (w.refuse ? refused : { value: env[String(e.name)] }));

  on("session.cwd", () => (w.refuse ? refused : { value: w.cwd ?? "/proj" }));

  on("session.id", () => (w.refuse || w.refuseId ? refused : { value: w.sessionId ?? "s1" }));

  on("session.messages", async () => {
    await w.messagesGate;

    return w.refuse ? refused : { value: w.messages ?? [] };
  });

  on("fs.exists", (_$, e) => {
    const p = String(e.path);

    fsCalls.push(`exists ${p}`);

    return w.refuse ? refused : { value: Object.hasOwn(files, p) || dirs.includes(p) };
  });

  on("fs.read", (_$, e) => {
    const p = String(e.path);

    fsCalls.push(`read ${p}`);

    if (w.hangRead) {
      return new Promise(() => {});
    }

    return !w.refuse && Object.hasOwn(files, p) ? { value: files[p] } : { deny: "ENOENT" };
  });

  on("fs.stat", async (_$, e) => {
    const p = String(e.path);

    fsCalls.push(`stat ${p}`);

    if (w.refuse) {
      return { deny: "ENOENT" };
    }

    if ((w.bins ?? []).includes(p)) {
      await w.binGate;

      return { value: { kind: "file", size: 1 } };
    }

    if (dirs.includes(p)) {
      return { value: { kind: "dir", size: 0 } };
    }

    if (Object.hasOwn(files, p)) {
      return { value: { kind: "file", size: w.sizes?.[p] ?? new TextEncoder().encode(files[p]).length } };
    }

    return { deny: "ENOENT" };
  });

  on("process.run", (_$, e) => {
    const argv = [...(e.argv as Array<string>)];

    runs.push(argv);

    inits.push(e.init);

    if (w.refuse) {
      return refused;
    }

    if (argv[1] === "which") {
      return w.which === "hang" ? new Promise(() => {}) : { value: { ...(w.which ?? { exitCode: 1, stdout: "" }), stderr: "" } };
    }

    if (argv[1] === "auth") {
      return w.auth === "hang" ? new Promise(() => {}) : { value: { ...(w.auth ?? { exitCode: 1, stdout: "" }), stderr: "" } };
    }

    return { value: { ...(w.usage ?? { exitCode: 0, stdout: "{}" }), stderr: "" } };
  });

  return { specs, jevCalls, asked, runs, inits, fsCalls, clock };
}

/**
 * Calls size-task.
 *
 * @param $ - The test's `$`.
 * @param input - The tool input (default a typo task).
 * @returns The tool's result or refusal.
 */
export const size = async ($: Runner, input: Record<string, unknown> = { task: "Fix a typo in the README." }) => (await $.tool.call({ tool: SIZE_TASK, ...input })) as { result?: string; deny?: string };

/**
 * Calls get-environment.
 *
 * @param $ - The test's `$`.
 * @returns The tool's result or refusal.
 */
export const environment = async ($: Runner) => (await $.tool.call({ tool: GET_ENVIRONMENT })) as { result?: string; deny?: string };

/**
 * Parses a get-environment answer.
 *
 * @param r - The tool's answer.
 * @returns The six flags.
 */
export const flags = (r: { result?: string }) => JSON.parse(r.result ?? "null") as Record<string, unknown>;

/**
 * Calls check-file.
 *
 * @param $ - The test's `$`.
 * @param input - The tool input.
 * @returns The tool's result or refusal.
 */
export const check = async ($: Runner, input: Record<string, unknown>) => (await $.tool.call({ tool: CHECK_FILE, ...input })) as { result?: string; deny?: string };

/**
 * The JSON text check-file answers, keys in the answer's order.
 *
 * @param o - The answer's fields.
 * @returns The expected result text.
 */
export const fileAnswer = (o: { exists: boolean; bytes: number; lensHeaders?: Array<string>; lensFooters?: Array<string> }) => JSON.stringify({ exists: o.exists, bytes: o.bytes, lensHeaders: o.lensHeaders ?? [], lensFooters: o.lensFooters ?? [] });

/**
 * The fake stat's default size for a text.
 *
 * @param s - The text.
 * @returns Its UTF-8 byte length.
 */
export const bytesOf = (s: string) => new TextEncoder().encode(s).length;
