// The mod's tests, one set for both runners: `pnpm test` runs them on src/hooks/register.ts through
// @kwitsch/vitest-plugin-claude-code-mod (vitest.config.ts), `pnpm test:plugin` on the built plugin/ under
// `claude plugin test` (development/scripts/plugin-test.ts), same names. The size-task tool (jev-api first, then a plain
// model), the get-environment tool (tool list, enabledPlugins settings for ponytail and chisle, CodeRabbit CLI,
// graphmind which, its session cache with one test per drop point) and the check-file tool (exists, stat size cap, read,
// lens lines). The fake environment is world.ts; the hook driven directly with an aborted signal is
// tests/abandoned.test.ts (vitest only: the engine has no such dispatch).
import { expect, mock, test } from "claude-code/testing";
import { ALL_FALSE, AUTH_OK, BIN, bytesOf, check, COMPACTION_PREFIX, environment, failed, FALLBACK_MODEL, fileAnswer, flags, GM_BIN, GM_SEARCH, JEV_REQUEST, jevAnswer, MAX_READ_BYTES, PROJECT_SETTINGS, said, setup, size, START, WHICH_OK } from "./world.ts";
import type { On, Runner, SessionMessage, World } from "./world.ts";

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

  expect(specs.length).toBe(1);
});

test("a confident jev-api answer is the size, with its probability, and the model is not asked", async ($, on) => {
  const { jevCalls, asked } = setup(on, { jev: { result: jevAnswer("L", 0.8) } });

  expect((await size($, { task: "Port a plugin", subsystems: ["a - b"] })).result).toBe("L (jev-api, probability 0.80)");

  expect(asked.length).toBe(0);
  expect(jevCalls[0]).toMatchObject({ state: "Port a plugin\na - b" });

  const q = (jevCalls[0] as { questions: Array<Record<string, unknown>> }).questions;

  expect(q.length).toBe(1);
  expect(q[0]).toMatchObject({ type: "choice" });

  const criteria = q[0]["criteria"] as Record<string, string>;

  expect(criteria["S"].includes("one single edit")).toBe(true);
  expect(criteria["XL"].includes("repository-wide")).toBe(true);
});

test("the threshold: probability 0.5 is taken, just below it goes to the model", async ($, on) => {
  setup(on, { jev: { result: jevAnswer("M", 0.5) }, model: said("L") });

  expect((await size($)).result).toBe("M (jev-api, probability 0.50)");
});

test("a probability below 0.5 goes to the model, whose letter is the size and which sees the task and descriptions", async ($, on) => {
  const { asked } = setup(on, { jev: { result: jevAnswer("M", 0.49) }, model: said("L\n") });

  const r = await size($, { task: "Rework the build" });

  expect(r.result).toBe(`L (model ${FALLBACK_MODEL}; jev-api was unsure: M at probability 0.49)`);
  expect(asked.length).toBe(1);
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

    expect(jevCalls.length).toBe(0);
    expect(asked.length).toBe(0);
  });
}

test("another plugin's tool call goes on untouched", async ($, on) => {
  const { jevCalls, asked } = setup(on);

  expect(await $.tool.call({ tool: "mcp__other__tool" })).toEqual({ result: "other" });

  expect(jevCalls.length).toBe(0);
  expect(asked.length).toBe(0);
});

test("a refused registration is retried once at once, then backs off instead of retrying on every call", async ($, on) => {
  let attempts = 0;

  mock.clock(on);

  on("tool.register", async () => {
    attempts++;

    throw new Error("session not bound");
  });

  on("tool.call", (_$, e) => (e.tool === JEV_REQUEST ? { deny: "request: not installed" } : { result: "other" }));

  on("tool.check", () => ({ decision: "allow" }));

  on("model.complete", () => ({ value: { isAnswered: false, reason: "boom" } }));

  on("ui.log", () => ({ value: undefined }));

  on("session.start", async (_$, e) => ({ cwd: e.cwd }));

  for (let i = 0; i < 4; i++) {
    await size($);
  }

  expect(attempts).toBe(2);
});

test("get-environment in an empty world answers exactly the six keys, all false", async ($, on) => {
  setup(on);

  await $.session.start(START);

  const r = await environment($);

  expect(r.deny).toBeUndefined();
  expect(flags(r)).toEqual(ALL_FALSE);
  expect(Object.keys(flags(r))).toEqual(["jevApi", "graphmind", "ponytail", "coderabbit", "chisle", "advisor"]);
});

test("a get-environment call before session.start registers only that tool and answers", async ($, on) => {
  const { specs } = setup(on);

  expect(flags(await environment($))).toEqual(ALL_FALSE);

  expect(specs.map((s) => s.name)).toEqual(["get-environment"]);
});

test("get-environment reports jevApi when mcp__jev-api__request is listed", async ($, on) => {
  setup(on, { world: { tools: ["mcp__jev-api__request", "mcp__other__x"] } });

  await $.session.start(START);

  expect(flags(await environment($))).toEqual({ ...ALL_FALSE, jevApi: true });
});

/** graphmind = gm_search listed AND `graphmind which` exits 0. */
const GRAPHMIND_ROWS: Array<[string, World, boolean]> = [
  ["listed and which exits 0", { tools: [GM_SEARCH, "mcp__other__x"], bins: [GM_BIN], which: WHICH_OK }, true],
  ["listed and which exits 1", { tools: [GM_SEARCH], bins: [GM_BIN], which: { exitCode: 1, stdout: "" } }, false],
  ["not listed and which exits 0", { bins: [GM_BIN], which: WHICH_OK }, false],
  ["found in ~/.local/bin", { tools: [GM_SEARCH], bins: ["/home/u/.local/bin/graphmind"], which: WHICH_OK }, true],
];

for (const [name, world, want] of GRAPHMIND_ROWS) {
  test(`get-environment: graphmind ${name}`, async ($, on) => {
    setup(on, { world });

    await $.session.start(START);

    expect(flags(await environment($))).toEqual({ ...ALL_FALSE, graphmind: want });
  });
}

test("get-environment: graphmind without a binary is false and runs no which", async ($, on) => {
  const { runs } = setup(on, { world: { tools: [GM_SEARCH], which: WHICH_OK } });

  await $.session.start(START);

  expect(flags(await environment($))).toEqual(ALL_FALSE);

  expect(runs).toEqual([]);
});

test("get-environment runs graphmind which in the session cwd, bounded by 4000 ms", async ($, on) => {
  const { runs, inits } = setup(on, { world: { tools: [GM_SEARCH], bins: [GM_BIN], which: WHICH_OK, cwd: "/wt" } });

  await $.session.start(START);

  await environment($);

  const i = runs.findIndex((a) => a[0] === GM_BIN && a[1] === "which");

  expect(i > -1).toBe(true);
  expect(inits[i]).toMatchObject({ cwd: "/wt", timeoutMs: 4000 });
});

test("a probe that outlives its 4000 ms bound spawns no CLI once the answer is out", async ($, on) => {
  let release = () => {};

  const binGate = new Promise<void>((r) => {
    release = r;
  });

  const { clock, runs } = setup(on, { world: { tools: [GM_SEARCH], bins: [BIN, GM_BIN], auth: AUTH_OK, which: WHICH_OK, binGate } });

  await $.session.start(START);

  const pending = environment($);

  await clock.advance(4000);

  expect(flags(await pending)).toEqual(ALL_FALSE);

  const before = runs.length;

  release();

  await clock.advance(1);

  expect(runs.slice(before)).toEqual([]);
});

test("graphmind not listed: which is never run, and the second call is served from the cache", async ($, on) => {
  const { runs, fsCalls } = setup(on, { world: { bins: [GM_BIN], which: WHICH_OK } });

  await $.session.start(START);

  expect(flags(await environment($))).toEqual(ALL_FALSE);

  expect(runs.filter((a) => a[1] === "which")).toEqual([]);

  const probes = fsCalls.length;

  expect(flags(await environment($))).toEqual(ALL_FALSE);

  expect(fsCalls.length).toBe(probes);
  expect(runs.filter((a) => a[1] === "which")).toEqual([]);
});

/** A settings text with chisle's entry. */
const chisleEntry = (v: boolean) => JSON.stringify({ enabledPlugins: { "chisle@chisle": v } });

/** Settings scopes and whether chisle counts as enabled in them. */
const CHISLE_ROWS: Array<[string, Record<string, string>, boolean]> = [
  ["enabled in the project settings", { "/proj/.claude/settings.json": chisleEntry(true) }, true],
  ["enabled in the user settings", { "/home/u/.claude/settings.json": chisleEntry(true) }, true],
  ["disabled locally although the project enables it", { "/proj/.claude/settings.local.json": chisleEntry(false), "/proj/.claude/settings.json": chisleEntry(true) }, false],
  ["absent from every scope", {}, false],
];

for (const [name, files, want] of CHISLE_ROWS) {
  test(`get-environment: chisle ${name}`, async ($, on) => {
    setup(on, { world: { files } });

    await $.session.start(START);

    expect(flags(await environment($))).toEqual({ ...ALL_FALSE, chisle: want });
  });
}

/** Settings scopes and whether an advisor model counts as configured in them. */
const ADVISOR_ROWS: Array<[string, Record<string, string>, boolean]> = [
  ["set in the user settings", { "/home/u/.claude/settings.json": JSON.stringify({ advisorModel: "fable" }) }, true],
  ["set in the project settings", { "/proj/.claude/settings.json": JSON.stringify({ advisorModel: "opus" }) }, true],
  ["empty string", { "/proj/.claude/settings.json": JSON.stringify({ advisorModel: "" }) }, false],
  ["absent from every scope", {}, false],
];

for (const [name, files, want] of ADVISOR_ROWS) {
  test(`get-environment: advisor ${name}`, async ($, on) => {
    setup(on, { world: { files } });

    await $.session.start(START);

    expect(flags(await environment($))).toEqual({ ...ALL_FALSE, advisor: want });
  });
}

/** A settings text with ponytail's entry. */
const ponytailEntry = (v: boolean) => JSON.stringify({ enabledPlugins: { "ponytail@kwitsch-plugins": v } });

const PONYTAIL_ROWS: Array<[string, Record<string, string>, Record<string, string>, boolean]> = [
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

const CODERABBIT_ROWS: Array<[string, World, boolean]> = [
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
  const { clock } = setup(on, { world: { tools: [GM_SEARCH], bins: [BIN, GM_BIN], auth: "hang", which: WHICH_OK } });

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

// The get-environment cache. A module reload (/reload-plugins, an edit, enabling the plugin) loads the module into a
// fresh vm context: the engine gives every test a fresh register(), so every test starts uncached (the reload drop point).

/** A compaction summary row. */
const summary = (text: string): SessionMessage => ({ role: "user", text: `${COMPACTION_PREFIX} ${text}` });

/**
 * Calls get-environment, lets `change` alter the world, calls it again and reports both answers and what the second
 * call probed (every probe run reads the settings files, so a re-probe always shows `fs` calls).
 *
 * @param $ - The test's `$`.
 * @param on - The test's `on`.
 * @param change - Alters the world fields and the settings files between the calls.
 * @param base - The world fields before the first call; the settings files start empty.
 * @returns Both answers and the `fs` calls of the second call.
 */
async function twoCalls($: Runner, on: On, change: (w: World, files: Record<string, string>) => void, base: World = {}) {
  const files: Record<string, string> = {};
  const world: World = { ...base, files };
  const { fsCalls } = setup(on, { world });

  await $.session.start(START);

  const first = flags(await environment($));

  const before = fsCalls.length;

  change(world, files);

  const second = flags(await environment($));

  return { first, second, probed: fsCalls.slice(before) };
}

test("get-environment: a second call with the same key answers from the cache and probes nothing", async ($, on) => {
  const { first, second, probed } = await twoCalls($, on, (_w, files) => {
    files[PROJECT_SETTINGS] = ponytailEntry(true);
  }, { bins: [BIN], auth: AUTH_OK });

  expect(first).toEqual({ ...ALL_FALSE, coderabbit: true });
  expect(second).toEqual(first);
  expect(probed).toEqual([]);
});

/** Each drop point: the world before the first call, and the change that must force a re-probe (ponytail turns on). */
const DROP_ROWS: Array<[string, World, (w: World, files: Record<string, string>) => void]> = [
  ["a new session id (/clear, /resume)", {}, (w, files) => {
    w.sessionId = "s2";

    files[PROJECT_SETTINGS] = ponytailEntry(true);
  }],
  ["a first compaction summary (/compact)", { messages: [{ role: "user", text: "hi" }] }, (w, files) => {
    w.messages = [{ role: "user", text: "hi" }, summary("one")];

    files[PROJECT_SETTINGS] = ponytailEntry(true);
  }],
  ["a second compaction summary with the earlier one kept (/compact)", { messages: [summary("one")] }, (w, files) => {
    w.messages = [summary("one"), { role: "user", text: "hi" }, summary("two")];

    files[PROJECT_SETTINGS] = ponytailEntry(true);
  }],
  ["an auto-compaction that restarts the rows at a new summary", { messages: [summary("one"), { role: "user", text: "hi" }] }, (w, files) => {
    w.messages = [summary("two")];

    files[PROJECT_SETTINGS] = ponytailEntry(true);
  }],
  ["a cwd change (worktree switch)", {}, (w, files) => {
    w.cwd = "/other";

    files["/other/.claude/settings.json"] = ponytailEntry(true);
  }],
];

for (const [name, base, change] of DROP_ROWS) {
  test(`get-environment: ${name} drops the cache and probes again`, async ($, on) => {
    const { first, second, probed } = await twoCalls($, on, change, base);

    expect(first).toEqual(ALL_FALSE);
    expect(second).toEqual({ ...ALL_FALSE, ponytail: true });
    expect(probed.length > 0).toBe(true);
  });
}

test("get-environment: a graphmind tool that appears in the listing drops the cache and graphmind turns true", async ($, on) => {
  const { first, second, probed } = await twoCalls($, on, (w) => {
    w.tools = [GM_SEARCH];
  }, { bins: [GM_BIN], which: WHICH_OK });

  expect(first).toEqual(ALL_FALSE);
  expect(second).toEqual({ ...ALL_FALSE, graphmind: true });
  expect(probed.length > 0).toBe(true);
});

test("get-environment: a refused session id means no caching, both calls probe", async ($, on) => {
  const { first, second, probed } = await twoCalls($, on, (_w, files) => {
    files[PROJECT_SETTINGS] = ponytailEntry(true);
  }, { refuseId: true });

  expect(first).toEqual(ALL_FALSE);
  expect(second).toEqual({ ...ALL_FALSE, ponytail: true });
  expect(probed.length > 0).toBe(true);
});

/** Calls get-environment while the key read settles after `ms` ms, then calls it again with the read instant; returns the second call's `fs` calls. */
async function keyReadAfter($: Runner, on: On, ms: number): Promise<Array<string>> {
  let open!: () => void;

  const world: World = {
    messagesGate: new Promise<void>((r) => {
      open = r;
    }),
  };

  const { clock, fsCalls } = setup(on, { world });

  await $.session.start(START);

  const pending = environment($);

  await clock.advance(ms);

  open();

  await pending;

  const before = fsCalls.length;

  await environment($);

  return fsCalls.slice(before);
}

test("get-environment: a key read that settles just before CACHE_KEY_MS is cached", async ($, on) => {
  expect(await keyReadAfter($, on, 999)).toEqual([]);
});

test("get-environment: a key read that outlasts CACHE_KEY_MS is not cached, the next call probes again", async ($, on) => {
  expect((await keyReadAfter($, on, 1000)).length > 0).toBe(true);
});

test("get-environment: an answer with a timed-out probe is not cached, the next call probes again", async ($, on) => {
  const world: World = { bins: [BIN], auth: "hang" };
  const { clock, runs } = setup(on, { world });

  await $.session.start(START);

  const pending = environment($);

  await clock.advance(4000);

  expect(flags(await pending)).toEqual(ALL_FALSE);

  const before = runs.length;

  world.auth = AUTH_OK;

  expect(flags(await environment($))).toEqual({ ...ALL_FALSE, coderabbit: true });

  expect(runs.slice(before).map((a) => a[1])).toContain("auth");
});

/** The exploration file path the check-file tests read. */
const EXPLORE = "/s/explore-x.md";
/** The exploration file text with two lenses, one with a multi-byte character. */
const EXPLORE_TEXT = "# Exploration reports\n\n## Lens: a_b\nbody é\n_End of lens: a_b_\n\n## Lens: c\nx\n_End of lens: c_\n";

test("check-file with lenses answers exists, the stat size and both lens lists", async ($, on) => {
  setup(on, { world: { files: { [EXPLORE]: EXPLORE_TEXT } } });

  await $.session.start(START);

  const r = await check($, { path: EXPLORE, lenses: true });

  expect(r.deny).toBeUndefined();
  // the fake stat's default size is the text's UTF-8 length (é is two bytes), not its UTF-16 length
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
const BAD_CHECK_INPUTS: Array<[Record<string, unknown>, string]> = [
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

  expect((await check($, { path: EXPLORE, lenses: true })).result).toBe(fileAnswer({ exists: true, bytes: MAX_READ_BYTES, lensHeaders: ["a_b", "c"], lensFooters: ["a_b", "c"] }));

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
