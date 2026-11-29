// Kit tests for src/hooks/register.ts of taskflow: the size-task tool (jev-api first, then a plain model), the
// get-environment tool (tool list, enabledPlugins settings, CodeRabbit CLI) and the check-file tool (exists, stat
// size cap, read, lens lines).
import type { On } from "claude-engine-vitest";
import { expect, it } from "vitest";
import { MAX_READ_BYTES } from "../src/hooks/check-file.ts";
import { register } from "../src/hooks/register.ts";
import { FALLBACK_MODEL } from "../src/hooks/size.ts";
import type { Engine } from "../src/hooks/types.ts";
import { CHECK_FILE, GET_ENVIRONMENT, JEV_REQUEST, jevAnswer, mock, SIZE_TASK, test } from "./support/size-kit.ts";
import type { Runner } from "./support/size-kit.ts";

type Jev = { result: string } | { deny: string };
type Model = { value: { isAnswered: true; text: string; usage: Record<string, number> } } | { value: { isAnswered: false; reason: string } };
/** What one CLI run answers. */
type Run = { exitCode: number; stdout: string };
/** The fake machine the environment probes and the file check look at. */
type World = {
  /** Full tool names `$.tool.list()` reports. */
  tools?: string[];
  /** Files `fs.exists`/`fs.read`/`fs.stat` know, path → text. */
  files?: Record<string, string>;
  /** Paths `fs.stat` reports as files (CLI candidates). */
  bins?: string[];
  /** Paths `fs.exists` reports and `fs.stat` answers as directories. */
  dirs?: string[];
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
  /** Every probe stub refuses. */
  refuse?: boolean;
};

const said = (text: string): Model => ({ value: { isAnswered: true, text, usage: { input_tokens: 1, output_tokens: 1 } } });
const failed: Model = { value: { isAnswered: false, reason: "boom" } };
const START = { cwd: "/proj", surface: "terminal", isInteractive: true };

/** Stubs every `$` op the module uses; `jev` answers jev-api's tool, `model` the plain model call, `world` the probes and the file check. Records what was asked. */
function setup(on: On, opts: { jev?: Jev; model?: Model; world?: World } = {}) {
  const specs: Record<string, unknown>[] = [];
  const jevCalls: Record<string, unknown>[] = [];
  const asked: Record<string, unknown>[] = [];
  const runs: string[][] = [];
  /** Every `fs.*` call as `<op> <path>`, in call order. */
  const fsCalls: string[] = [];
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
    // The kit resolves a mod's $.tool.call to the stub's `value`; a bare `{ deny }` would reject (the real engine resolves it)
    if (e.tool !== JEV_REQUEST) return { value: { result: "other" } };
    jevCalls.push(e);
    return { value: opts.jev ?? { deny: "request: not installed" } };
  });
  on("tool.check", () => ({ decision: "allow" }));
  on("model.complete", (_$, e) => {
    asked.push(e);
    return opts.model ?? failed;
  });
  on("ui.log", () => ({ value: undefined }));
  on("session.start", async (_$, e) => ({ cwd: e.cwd }));
  on("tool.list", () => (w.refuse ? refused : { value: (w.tools ?? []).map((name) => ({ name, description: "", mcp: true })) }));
  on("env.get", (_$, e) => (w.refuse ? refused : { value: env[String(e.name)] }));
  on("session.cwd", () => (w.refuse ? refused : { value: "/proj" }));
  on("fs.exists", (_$, e) => {
    const p = String(e.path);
    fsCalls.push(`exists ${p}`);
    return w.refuse ? refused : { value: Object.hasOwn(files, p) || dirs.includes(p) };
  });
  on("fs.read", (_$, e) => {
    const p = String(e.path);
    fsCalls.push(`read ${p}`);
    if (w.hangRead) return new Promise(() => {});
    return !w.refuse && Object.hasOwn(files, p) ? { value: files[p] } : { deny: "ENOENT" };
  });
  on("fs.stat", (_$, e) => {
    const p = String(e.path);
    fsCalls.push(`stat ${p}`);
    if (w.refuse) return { deny: "ENOENT" };
    if ((w.bins ?? []).includes(p)) return { value: { kind: "file", size: 1, isLink: false } };
    if (dirs.includes(p)) return { value: { kind: "dir", size: 0, isLink: false } };
    if (Object.hasOwn(files, p)) return { value: { kind: "file", size: w.sizes?.[p] ?? new TextEncoder().encode(files[p]).length, isLink: false } };
    return { deny: "ENOENT" };
  });
  on("process.run", (_$, e) => {
    const argv = [...(e.argv as string[])];
    runs.push(argv);
    if (w.refuse) return refused;
    if (argv[1] === "auth") return w.auth === "hang" ? new Promise(() => {}) : { value: { ...(w.auth ?? { exitCode: 1, stdout: "" }), stderr: "" } };
    return { value: { ...(w.usage ?? { exitCode: 0, stdout: "{}" }), stderr: "" } };
  });
  return { specs, jevCalls, asked, runs, fsCalls, clock };
}

const size = async ($: Runner, input: Record<string, unknown> = { task: "Fix a typo in the README." }) => (await $.tool.call({ tool: SIZE_TASK, ...input })) as { result?: string; deny?: string };
const environment = async ($: Runner) => (await $.tool.call({ tool: GET_ENVIRONMENT })) as { result?: string; deny?: string };
const flags = (r: { result?: string }) => JSON.parse(r.result ?? "null") as Record<string, unknown>;
const ALL_FALSE = { jevApi: false, graphmind: false, ponytail: false, coderabbit: false };

test("session.start registers size-task, then get-environment, then check-file, all deferred", async ($, on) => {
  const { specs } = setup(on);
  await $.session.start(START);
  expect(specs.map((s) => s.name)).toEqual(["size-task", "get-environment", "check-file"]);
  expect(specs[0]).toMatchObject({ isDeferred: true, inputSchema: { type: "object", required: ["task"] } });
  expect(specs[1]).toMatchObject({ isDeferred: true, inputSchema: { type: "object", properties: {}, required: [] } });
  expect(specs[2]).toMatchObject({ isDeferred: true, inputSchema: { type: "object", required: ["path"] } });
});

test("a call before session.start registers the tool and answers", async ($, on) => {
  const { specs } = setup(on, { jev: { result: jevAnswer("S", 0.9) } });
  expect((await size($)).result).toMatch(/^S /);
  expect(specs).toHaveLength(1);
});

test("a confident jev-api answer is the size, with its probability, and the model is not asked", async ($, on) => {
  const { jevCalls, asked } = setup(on, { jev: { result: jevAnswer("L", 0.8) } });
  expect((await size($, { task: "Port a plugin", subsystems: ["a - b"] })).result).toBe("L (jev-api, probability 0.80)");
  expect(asked).toHaveLength(0);
  expect(jevCalls[0]).toMatchObject({ state: "Port a plugin\na - b" });
  const q = (jevCalls[0] as { questions: Record<string, unknown>[] }).questions;
  expect(q).toHaveLength(1);
  expect(q[0]).toMatchObject({ type: "choice", criteria: { S: expect.stringContaining("one single edit"), XL: expect.stringContaining("repository-wide") } });
});

test("the threshold: probability 0.5 is taken, just below it goes to the model", async ($, on) => {
  setup(on, { jev: { result: jevAnswer("M", 0.5) }, model: said("L") });
  expect((await size($)).result).toBe("M (jev-api, probability 0.50)");
});

test("a probability below 0.5 goes to the model, whose letter is the size and which sees the task and descriptions", async ($, on) => {
  const { asked } = setup(on, { jev: { result: jevAnswer("M", 0.49) }, model: said("L\n") });
  const r = await size($, { task: "Rework the build" });
  expect(r.result).toBe(`L (model ${FALLBACK_MODEL}; jev-api was unsure: M at probability 0.49)`);
  expect(asked).toHaveLength(1);
  expect(asked[0]).toMatchObject({ model: FALLBACK_MODEL });
  expect(String(asked[0]["prompt"])).toContain("Rework the build");
  expect(String(asked[0]["prompt"])).toContain("XL: repository-wide");
});

for (const [name, jev] of [["a refusal", { deny: "request: HTTP 500" }], ["a result that is no choice answer", { result: "[]" }], ["a result that is not json", { result: "oops" }]] as const) {
  test(`${name} from jev-api goes to the model`, async ($, on) => {
    setup(on, { jev, model: said("XL") });
    expect((await size($)).result).toBe(`XL (model ${FALLBACK_MODEL}; jev-api gave no answer)`);
  });
}

test("when the model fails too, jev-api's unsure answer is still the size", async ($, on) => {
  setup(on, { jev: { result: jevAnswer("M", 0.4) }, model: failed });
  expect((await size($)).result).toBe("M (jev-api, probability 0.40 below 0.5; the model call failed)");
});

test("a model reply that is no size counts as a failure", async ($, on) => {
  setup(on, { jev: { result: jevAnswer("L", 0.3) }, model: said("It depends") });
  expect((await size($)).result).toMatch(/^L \(jev-api, probability 0.30 below/);
});

test("nothing answered: a refusal naming the tool", async ($, on) => {
  setup(on, { model: failed });
  expect((await size($)).deny).toBe("size-task: neither jev-api nor the model gave a size");
});

for (const input of [{}, { task: " " }, { task: "x", subsystems: "a" }]) {
  test(`invalid input ${JSON.stringify(input)} is refused before anything is asked`, async ($, on) => {
    const { jevCalls, asked } = setup(on, { jev: { result: jevAnswer("S", 0.9) } });
    expect((await size($, input)).deny).toMatch(/^size-task: /);
    expect(jevCalls).toHaveLength(0);
    expect(asked).toHaveLength(0);
  });
}

test("another plugin's tool call goes on untouched", async ($, on) => {
  const { jevCalls, asked } = setup(on);
  expect(await $.tool.call({ tool: "mcp__other__tool" })).toMatchObject({ value: { result: "other" } });
  expect(jevCalls).toHaveLength(0);
  expect(asked).toHaveLength(0);
});

test("a refused registration is retried once at once, then backs off instead of retrying on every call", async ($, on) => {
  let attempts = 0;
  mock.clock(on);
  on("tool.register", async () => {
    attempts++;
    throw new Error("session not bound");
  });
  on("tool.call", (_$, e) => (e.tool === JEV_REQUEST ? { value: { deny: "request: not installed" } } : { value: { result: "other" } }));
  on("tool.check", () => ({ decision: "allow" }));
  on("model.complete", () => ({ value: { isAnswered: false, reason: "boom" } }));
  on("ui.log", () => ({ value: undefined }));
  on("session.start", async (_$, e) => ({ cwd: e.cwd }));
  for (let i = 0; i < 4; i++) await size($);
  expect(attempts).toBe(2);
});

test("get-environment in an empty world answers exactly the four keys, all false", async ($, on) => {
  setup(on);
  await $.session.start(START);
  const r = await environment($);
  expect(r.deny).toBeUndefined();
  expect(flags(r)).toEqual(ALL_FALSE);
  expect(Object.keys(flags(r))).toEqual(["jevApi", "graphmind", "ponytail", "coderabbit"]);
});

test("a get-environment call before session.start registers only that tool and answers", async ($, on) => {
  const { specs } = setup(on);
  expect(flags(await environment($))).toEqual(ALL_FALSE);
  expect(specs.map((s) => s.name)).toEqual(["get-environment"]);
});

for (const [name, key] of [["mcp__jev-api__request", "jevApi"], ["mcp__graphmind__gm_search", "graphmind"]] as const) {
  test(`get-environment reports ${key} when ${name} is listed`, async ($, on) => {
    setup(on, { world: { tools: [name, "mcp__other__x"] } });
    await $.session.start(START);
    expect(flags(await environment($))).toEqual({ ...ALL_FALSE, [key]: true });
  });
}

/** A settings text with ponytail's entry. */
const ponytailEntry = (v: boolean) => JSON.stringify({ enabledPlugins: { "ponytail@kwitsch-plugins": v } });
const PONYTAIL_ROWS: [string, Record<string, string>, Record<string, string>, boolean][] = [
  ["enabled in the project settings", { "/proj/.claude/settings.json": ponytailEntry(true) }, {}, true],
  ["enabled in the user settings", { "/home/u/.claude/settings.json": ponytailEntry(true) }, {}, true],
  ["disabled locally although the project enables it", { "/proj/.claude/settings.local.json": ponytailEntry(false), "/proj/.claude/settings.json": ponytailEntry(true) }, {}, false],
  ["enabled in CLAUDE_CONFIG_DIR's settings", { "/cfg/settings.json": ponytailEntry(true) }, { CLAUDE_CONFIG_DIR: "/cfg" }, true],
  ["absent from every scope", {}, {}, false],
];
for (const [name, files, env, want] of PONYTAIL_ROWS) {
  test(`get-environment: ponytail ${name}`, async ($, on) => {
    setup(on, { world: { files, env } });
    await $.session.start(START);
    expect(flags(await environment($))).toEqual({ ...ALL_FALSE, ponytail: want });
  });
}

const BIN = "/usr/bin/coderabbit";
const AUTH_OK: Run = { exitCode: 0, stdout: JSON.stringify({ authenticated: true }) };
const CODERABBIT_ROWS: [string, World, boolean][] = [
  ["installed and authenticated", { bins: [BIN], auth: AUTH_OK }, true],
  ["found in ~/.local/bin", { bins: ["/home/u/.local/bin/coderabbit"], auth: AUTH_OK }, true],
  ["not authenticated", { bins: [BIN], auth: { exitCode: 0, stdout: JSON.stringify({ authenticated: false }) } }, false],
  ["auth status failing", { bins: [BIN], auth: { exitCode: 1, stdout: JSON.stringify({ authenticated: true }) } }, false],
  ["review allowance used up", { bins: [BIN], auth: AUTH_OK, usage: { exitCode: 0, stdout: JSON.stringify({ reviews: { remaining: 0 } }) } }, false],
  ["usage failing counts as allowance unknown", { bins: [BIN], auth: AUTH_OK, usage: { exitCode: 1, stdout: "" } }, true],
];
for (const [name, world, want] of CODERABBIT_ROWS) {
  test(`get-environment: coderabbit ${name}`, async ($, on) => {
    setup(on, { world });
    await $.session.start(START);
    expect(flags(await environment($))).toEqual({ ...ALL_FALSE, coderabbit: want });
  });
}

test("get-environment without a coderabbit binary runs no CLI", async ($, on) => {
  const { runs } = setup(on, { world: { auth: AUTH_OK } });
  await $.session.start(START);
  expect(flags(await environment($))).toEqual(ALL_FALSE);
  expect(runs).toEqual([]);
});

test("a CodeRabbit probe that never answers counts as false at 4000 ms, not before, and the other flags still answer", async ($, on) => {
  const { clock } = setup(on, { world: { tools: ["mcp__graphmind__gm_search"], bins: [BIN], auth: "hang" } });
  await $.session.start(START);
  let settled = false;
  const pending = environment($).then((r) => {
    settled = true;
    return r;
  });
  await clock.advance(3999);
  expect(settled).toBe(false);
  await clock.advance(1);
  expect(flags(await pending)).toEqual({ ...ALL_FALSE, graphmind: true });
});

test("every probe stub refusing still answers, all false", async ($, on) => {
  setup(on, { world: { refuse: true, tools: ["mcp__graphmind__gm_search"], bins: [BIN], auth: AUTH_OK } });
  await $.session.start(START);
  const r = await environment($);
  expect(r.deny).toBeUndefined();
  expect(flags(r)).toEqual(ALL_FALSE);
});

// The kit drops whatever an abandoned dispatch returns, so this drives the hook directly with an aborted signal.
it("an abandoned get-environment call answers a refusal", async () => {
  const hooks = new Map<string, (...args: unknown[]) => Promise<unknown>>();
  register(((event: string, hook: (...args: unknown[]) => Promise<unknown>) => void hooks.set(event, hook)) as unknown as Parameters<typeof register>[0]);
  const $ = {
    tool: { register: async (s: { name: string }) => ({ tool: `mcp__taskflow__${s.name}` }), list: async () => [], call: async () => ({}) },
    env: { get: async () => undefined },
    fs: { exists: async () => false, read: async () => "", stat: async () => Promise.reject(new Error("ENOENT")) },
    session: { cwd: async () => "/proj" },
    process: { run: async () => ({ exitCode: 1, stdout: "", stderr: "" }) },
    clock: { after: () => ({ cancel() {} }) },
    ui: { log: () => undefined },
    model: { complete: async () => ({ isAnswered: false, reason: "unused" }) },
  };
  const ctl = new AbortController();
  ctl.abort();
  const r = await hooks.get("tool.call")?.($, { tool: GET_ENVIRONMENT }, Object.assign(async () => ({}), { signal: ctl.signal }));
  expect(r).toEqual({ deny: "get-environment: the call was abandoned" });
});

/** Calls check-file with the given input and returns its result or denial. */
const check = async ($: Runner, input: Record<string, unknown>) => (await $.tool.call({ tool: CHECK_FILE, ...input })) as { result?: string; deny?: string };
/** The JSON text check-file answers, keys in the answer's order. */
const fileAnswer = (o: { exists: boolean; bytes: number; lensHeaders?: string[]; lensFooters?: string[] }) => JSON.stringify({ exists: o.exists, bytes: o.bytes, lensHeaders: o.lensHeaders ?? [], lensFooters: o.lensFooters ?? [] });
/** The UTF-8 byte count of a string. */
const bytesOf = (s: string) => new TextEncoder().encode(s).length;
/** The exploration file path the check-file tests read. */
const EXPLORE = "/s/explore-x.md";
/** The exploration file text with two lenses, one with a multi-byte character. */
const EXPLORE_TEXT = "# Exploration reports\n\n## Lens: a_b\nbody é\n_End of lens: a_b_\n\n## Lens: c\nx\n_End of lens: c_\n";

test("check-file with lenses answers exists, the UTF-8 byte count and both lens lists", async ($, on) => {
  setup(on, { world: { files: { [EXPLORE]: EXPLORE_TEXT } } });
  await $.session.start(START);
  const r = await check($, { path: EXPLORE, lenses: true });
  expect(r.deny).toBeUndefined();
  // é is two bytes: the count is UTF-8, not UTF-16 code units
  expect(bytesOf(EXPLORE_TEXT)).toBe(EXPLORE_TEXT.length + 1);
  expect(r.result).toBe(fileAnswer({ exists: true, bytes: bytesOf(EXPLORE_TEXT), lensHeaders: ["a_b", "c"], lensFooters: ["a_b", "c"] }));
});

test("check-file without lenses answers empty lens lists", async ($, on) => {
  setup(on, { world: { files: { [EXPLORE]: EXPLORE_TEXT } } });
  await $.session.start(START);
  expect((await check($, { path: EXPLORE })).result).toBe(fileAnswer({ exists: true, bytes: bytesOf(EXPLORE_TEXT) }));
});

test("check-file on a missing file answers exists false, bytes 0, empty lists", async ($, on) => {
  setup(on);
  await $.session.start(START);
  expect((await check($, { path: "/s/missing.json", lenses: true })).result).toBe(fileAnswer({ exists: false, bytes: 0 }));
});

/** Invalid check-file inputs with the denial text each one gets. */
const BAD_CHECK_INPUTS: [Record<string, unknown>, string][] = [
  [{ path: "a/b" }, "check-file: path must be an absolute path"],
  [{ path: "" }, "check-file: path must be an absolute path"],
  [{ path: 5 }, "check-file: path must be an absolute path"],
  [{}, "check-file: path must be an absolute path"],
  [{ path: "/s/x.md", lenses: "yes" }, "check-file: lenses must be a boolean"],
];
for (const [input, deny] of BAD_CHECK_INPUTS) {
  test(`check-file refuses ${JSON.stringify(input)} before any fs call`, async ($, on) => {
    const { fsCalls } = setup(on, { world: { files: { "/s/x.md": "x" } } });
    await $.session.start(START);
    expect((await check($, input)).deny).toBe(deny);
    expect(fsCalls).toEqual([]);
  });
}

test("check-file: a stat size over the cap with lenses is refused without reading", async ($, on) => {
  const { fsCalls } = setup(on, { world: { files: { [EXPLORE]: EXPLORE_TEXT }, sizes: { [EXPLORE]: MAX_READ_BYTES + 1 } } });
  await $.session.start(START);
  expect((await check($, { path: EXPLORE, lenses: true })).deny).toBe("check-file: file over the 8 MiB cap");
  expect(fsCalls.filter((c) => c.startsWith("read "))).toEqual([]);
});

test("check-file: a stat size over the cap without lenses answers the stat size without reading", async ($, on) => {
  const { fsCalls } = setup(on, { world: { files: { [EXPLORE]: EXPLORE_TEXT }, sizes: { [EXPLORE]: MAX_READ_BYTES + 1 } } });
  await $.session.start(START);
  expect((await check($, { path: EXPLORE })).result).toBe(fileAnswer({ exists: true, bytes: MAX_READ_BYTES + 1 }));
  expect(fsCalls.filter((c) => c.startsWith("read "))).toEqual([]);
});

test("check-file: a stat size of exactly the cap is read and answered", async ($, on) => {
  const { fsCalls } = setup(on, { world: { files: { [EXPLORE]: EXPLORE_TEXT }, sizes: { [EXPLORE]: MAX_READ_BYTES } } });
  await $.session.start(START);
  expect((await check($, { path: EXPLORE, lenses: true })).result).toBe(fileAnswer({ exists: true, bytes: bytesOf(EXPLORE_TEXT), lensHeaders: ["a_b", "c"], lensFooters: ["a_b", "c"] }));
  expect(fsCalls).toContain(`read ${EXPLORE}`);
});

test("check-file on a directory is refused", async ($, on) => {
  setup(on, { world: { dirs: ["/s/d"] } });
  await $.session.start(START);
  expect((await check($, { path: "/s/d" })).deny).toBe("check-file: \"/s/d\" is not a file");
});

test("check-file with every fs stub refusing answers a refusal", async ($, on) => {
  setup(on, { world: { refuse: true, files: { [EXPLORE]: EXPLORE_TEXT } } });
  await $.session.start(START);
  const r = await check($, { path: EXPLORE, lenses: true });
  expect(r.result).toBeUndefined();
  expect(r.deny).toMatch(/^check-file: /);
});

test("a check-file call before session.start registers only that tool and answers", async ($, on) => {
  const { specs } = setup(on, { world: { files: { [EXPLORE]: EXPLORE_TEXT } } });
  expect((await check($, { path: EXPLORE })).result).toBe(fileAnswer({ exists: true, bytes: bytesOf(EXPLORE_TEXT) }));
  expect(specs.map((s) => s.name)).toEqual(["check-file"]);
});

test("a check-file read that never answers is refused at 4000 ms, not before", async ($, on) => {
  const { clock } = setup(on, { world: { files: { [EXPLORE]: EXPLORE_TEXT }, hangRead: true } });
  await $.session.start(START);
  let settled = false;
  const pending = check($, { path: EXPLORE, lenses: true }).then((r) => {
    settled = true;
    return r;
  });
  await clock.advance(3999);
  expect(settled).toBe(false);
  await clock.advance(1);
  expect((await pending).deny).toBe("check-file: the file check timed out");
});

/**
 * A fake engine for driving the `tool.call` hook directly.
 *
 * @param fs - The file system the fake answers with.
 * @returns The fake engine.
 */
function fakeEngine(fs: Engine["fs"]): Engine {
  return {
    tool: { register: async (s) => ({ tool: `mcp__taskflow__${s.name}` }), list: async () => [], call: async () => ({}) },
    env: { get: async () => undefined },
    fs,
    session: { cwd: async () => "/proj" },
    process: { run: async () => ({ exitCode: 1, stdout: "", stderr: "" }) },
    clock: { after: () => ({ cancel() {} }) },
    ui: { log: () => undefined },
    model: { complete: async () => ({ isAnswered: false, reason: "unused" }) },
  };
}

/**
 * Calls check-file through a freshly registered module's `tool.call` hook, outside the kit (the kit drops what an abandoned dispatch returns).
 *
 * @param $ - The fake engine.
 * @param input - The tool input.
 * @param signal - The dispatch's abort signal.
 * @returns What the hook answered.
 */
async function callCheckDirect($: Engine, input: Record<string, unknown>, signal: AbortSignal): Promise<unknown> {
  const hooks = new Map<string, (...args: unknown[]) => Promise<unknown>>();
  register(((event: string, hook: (...args: unknown[]) => Promise<unknown>) => void hooks.set(event, hook)) as unknown as Parameters<typeof register>[0]);
  return hooks.get("tool.call")?.($, { tool: CHECK_FILE, ...input }, Object.assign(async () => ({}), { signal }));
}

it("an abandoned check-file call answers a refusal", async () => {
  const $ = fakeEngine({ exists: async () => true, read: async () => "## Lens: a\n", stat: async () => ({ kind: "file", size: 11, isLink: false }) });
  const ctl = new AbortController();
  ctl.abort();
  expect(await callCheckDirect($, { path: "/s/x.md", lenses: true }, ctl.signal)).toEqual({ deny: "check-file: the call was abandoned" });
});

it("without a numeric stat size the file is read first, then the cap applies (read-then-check fallback)", async () => {
  const texts: Record<string, string> = { "/s/edge.md": "x".repeat(MAX_READ_BYTES), "/s/big.md": "x".repeat(MAX_READ_BYTES + 1) };
  const live = new AbortController().signal;
  // The engine may omit size (or answer a non-number) at runtime; the typed fake reaches that only through unknown.
  const stats = [async () => ({ kind: "file", isLink: false }), async () => ({ kind: "file", size: "9", isLink: false })] as unknown as Engine["fs"]["stat"][];
  for (const stat of stats) {
    const $ = fakeEngine({ exists: async () => true, read: async (p) => texts[p] ?? "", stat });
    expect(await callCheckDirect($, { path: "/s/edge.md", lenses: true }, live)).toEqual({ result: fileAnswer({ exists: true, bytes: MAX_READ_BYTES }) });
    expect(await callCheckDirect($, { path: "/s/big.md", lenses: true }, live)).toEqual({ deny: "check-file: file over the 8 MiB cap" });
    expect(await callCheckDirect($, { path: "/s/big.md" }, live)).toEqual({ result: fileAnswer({ exists: true, bytes: MAX_READ_BYTES + 1 }) });
  }
});
