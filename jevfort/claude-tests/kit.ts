// The shared fake environment of jevfort's tests, bound to the source src/hooks/register.ts on the vitest plugin and to the
// built register.js under `claude plugin test`: the fake Jev (jev-api's request tool) and the stubs beneath the mod, in the
// shapes the real engine answers (.claude/rules/hook-tests.md).
import { mock } from "claude-code/testing";
import type { TestApi } from "claude-code/testing";
import { NEUTRAL, questionId, REQUEST_TOOL, TOOL_PREFIX } from "./world.js";

/** The test's `on`, taken from the kit's own types. */
export type On = Parameters<typeof mock.clock>[0];

export { NEUTRAL, questionId, REQUEST_TOOL };

/** The session's working directory. */
export const CWD = "/proj";
/** The session id the fake answers. */
export const SID = "sid-1";

/** The listing of a jev-api that has the request tool. */
export const JEV_TOOLS = [{ name: REQUEST_TOOL, description: "Ask Jev several questions", mcp: true }];
/** The removed jev-api single-question tools, which lack the request tool. */
export const SINGLE_TOOLS = ["noul", "choice", "score"].map((t) => ({ name: TOOL_PREFIX + t, description: `Ask Jev a ${t} question`, mcp: true }));

/** One question of a request call as the fake saw it: its id (its instructions when unknown), its input, the call's `state` (JSON text) and the call's index (0 for the first request call). */
export type Asked = { id: string; type: string; instructions: string; state: string; criteria?: unknown; timeout?: unknown; call: number };

/** The fake Jev, called once per request question: the answer object, a raw result string (the whole request result), a number (an HTTP error status: the request denies), `undefined` (a neutral answer), or a Promise that never settles (no answer). */
export type Jev = (q: Asked) => Record<string, unknown> | string | number | undefined | Promise<never>;

export type Msg = { role: "user" | "assistant"; text: string; toolUses: Array<Record<string, unknown>>; toolResults?: Array<Record<string, unknown>> };

export type Chunk = { kind: string; [k: string]: unknown };

/** The test's `$` (the kit does not export its type): `$.<ns>.<event>` fires an event. */
export type Runner = TestApi;

/** The options of `setup`: the messages, Jev's answers and what the environment holds; `wrapMocks` lets `over` reach the clock and store stubs (see {@link overridable}). */
export type SetupOpts = { messages: Array<Msg>; jev: Jev; cwd?: () => string; files?: Array<string>; links?: Array<string>; packageJson?: object | string; makefile?: string; env?: Record<string, string>; store?: Record<string, unknown>; existsDenied?: boolean; statHangs?: boolean; locks?: Array<string>; sizes?: Record<string, number>; tools?: Array<{ name: string; description: string; mcp: boolean }> | null; wrapMocks?: boolean };

/** A hook function, taken from the kit's own types. */
type Hook = Parameters<On>[2];

/**
 * Wraps a tool-call override for events beneath the request tool: the request tool goes on to the fake Jev, any other
 * call is answered by `fn`.
 *
 * @param fn - The answer for every call that is not the request tool's.
 * @returns The override to hand to the `over` of `setup`.
 */
export const below = (fn: Hook): Hook => (a, e, next) => (e.tool === REQUEST_TOOL ? next(e) : fn(a, e, next));

/**
 * A `tool.check` stub that gives Claude Code's verdict `answer` for every call but the request tool's: the engine
 * checks the mod's own `$.tool.call` too, and a verdict other than allow would stop its request to Jev.
 *
 * @param answer - The verdict beneath the mod.
 * @returns The stub for `on("tool.check", ...)`.
 */
export const beneathCheck = (answer: Record<string, unknown>): Hook => (_$, e) => (e.tool === REQUEST_TOOL ? { decision: "allow" } : answer);

/**
 * Wraps the test's `on` so that every stub registered through the wrapper answers through the test's override of its
 * event when it has one (the engine refuses a second `on` for an event, so a test cannot stack a stub above one of the
 * kit's).
 *
 * @param testOn - The test's `on`.
 * @param wrapMocks - Whether the kit's mocks (`clock.*`, `store.*`) register through the wrapper too, so that `over` can
 * reach them. The engine accepts that; the vitest plugin does not (`mock: pass the test's own on`, see the blocked
 * tests): only a test that must hook above a mock's stub sets it.
 * @returns `on` to register the stubs with, `mockOn` to hand to the kit's mocks, and `over(event, fn)`: the test's own
 * hook ahead of the stub of `event` (it sees every call, answers in its place, or goes on to the stub with
 * `next(e)`); set before the first `$` call.
 */
export function overridable(testOn: On, wrapMocks = false) {
  const overrides = new Map<string, Hook>();

  const on = ((event: string, ...rest: Array<unknown>) => {
    const fn = rest.at(-1) as Hook;

    // A streaming hook (turn.step, process.spawn) must stay an async generator: it takes no override.
    if (fn.constructor.name === "AsyncGeneratorFunction") {
      return testOn(event, ...(rest as [never]));
    }

    const wrapped: Hook = (a, e, next) => {
      const over = overrides.get(event);

      // The `next` an override gets runs the stub below it and keeps the hook's own `signal`.
      return over ? over(a, e, Object.assign((x: Record<string, unknown>) => fn(a, x, next), { to: next.to, origin: next.origin, event: next.event, signal: next.signal }) as typeof next) : fn(a, e, next);
    };

    return rest.length === 1 ? testOn(event, wrapped) : testOn(event, rest[0] as Record<string, unknown>, wrapped);
  }) as On;

  const over = (event: string, fn: Hook) => {
    if (!wrapMocks && /^(clock|store)\./.test(event)) {
      throw new Error(`over("${event}") needs the wrapMocks option: that stub belongs to a kit mock`);
    }

    overrides.set(event, fn);
  };

  return { on, mockOn: wrapMocks ? on : testOn, over };
}

/**
 * Answers every call the mod makes on `$` (one stub per event). The request tool is listed and answered from `jev`: the
 * stub answers the tool result `{ result }`, or `{ deny }` for a denied request; any other tool answers
 * `{ result: "tool output" }`.
 *
 * @param testOn - The test's `on`.
 * @param opts - The messages, the fake Jev and what the environment holds.
 * @returns What the stubs saw, the clock, and `over` of {@link overridable}.
 */
export function setup(testOn: On, opts: SetupOpts) {
  const sent: Array<Asked> = [];
  let requestCalls = 0;
  let reads = 0;
  const statted: Array<string> = [];
  const { on, mockOn, over } = overridable(testOn, opts.wrapMocks);
  // Not `mock.env`: the engine's kit copies its variables, and the tests change `env` between calls.
  const env = opts.env ?? {};

  on("env.get", (_$, e) => ({ value: Object.hasOwn(env, String(e.name)) ? env[String(e.name)] : undefined }));

  mock.store(mockOn, opts.store ?? {});

  const clock = mock.clock(mockOn);

  on("session.messages", () => {
    reads++;

    return { value: [...opts.messages] };
  });

  on("session.cwd", () => ({ value: opts.cwd?.() ?? CWD }));

  on("session.id", () => ({ value: SID }));

  // `existsDenied` refuses every `fs.exists` probe, as a hook above or the engine may; `locks` are the project's lock files.
  on("fs.exists", (_$, e) => (opts.existsDenied ? { deny: "EACCES" } : { value: (Boolean(opts.packageJson) && e.path === `${CWD}/package.json`) || (opts.locks ?? []).some((f) => e.path === `${CWD}/${f}`) }));

  on("fs.stat", (_$, e) => {
    statted.push(String(e.path));

    if (opts.statHangs) {
      return new Promise<never>(() => {});
    }

    const isLink = (opts.links ?? []).includes(String(e.path));

    return isLink || (opts.files ?? []).includes(String(e.path)) ? { value: { kind: "file", size: opts.sizes?.[String(e.path)] ?? 100, mtimeMs: 0, isLink } } : { deny: "ENOENT" };
  });

  on("fs.read", (_$, e) => {
    if (opts.makefile !== undefined && e.path === `${CWD}/Makefile`) {
      return { value: opts.makefile };
    }

    return opts.packageJson && e.path === `${CWD}/package.json` ? { value: typeof opts.packageJson === "string" ? opts.packageJson : JSON.stringify(opts.packageJson) } : { deny: "ENOENT" };
  });

  on("ui.status", () => ({ value: undefined }));

  // `tools: null` makes the listing fail.
  on("tool.list", () => (opts.tools === null ? { deny: "tool.list failed" } : { value: opts.tools ?? JEV_TOOLS }));

  on("tool.call", async (_$, e) => {
    if (e.tool !== REQUEST_TOOL) {
      return { result: "tool output" };
    }

    // Counted before the deny: a call at an unlisted tool records no question in `sent`, so `calls()` is the only trace that the mod asked.
    const call = requestCalls++;

    // As the engine: a tool that is not listed is unknown, so the mod's call rejects.
    if (opts.tools === null || (opts.tools !== undefined && !opts.tools.some((t) => t.name === REQUEST_TOOL))) {
      throw new Error(`unknown tool ${REQUEST_TOOL}`);
    }

    const asked = (e.questions as Array<{ type: string; instructions: string; criteria?: unknown }>).map((b): Asked => ({ ...b, id: questionId(b.instructions) ?? b.instructions, state: String(e.state), timeout: e.timeout, call }));

    sent.push(...asked);

    const answers = await Promise.all(asked.map(async (q) => opts.jev(q)));

    // `{ __deny: text }` makes the request deny with that text (an error body of any size).
    const denied = answers.find((a) => typeof a === "object" && a !== null && "__deny" in a) as { __deny: string } | undefined;

    if (denied) {
      return { deny: denied.__deny };
    }

    const status = answers.find((a) => typeof a === "number");

    if (status !== undefined) {
      return { deny: `request: HTTP ${status}` };
    }

    const raw = answers.find((a) => typeof a === "string");

    return { result: raw ?? JSON.stringify(answers.map((a, i) => a ?? NEUTRAL[asked[i].type])) };
  });

  return { sent, clock, statted, over, calls: () => requestCalls, reads: () => reads };
}

// Stubs beneath the mod: the turn's end, and the prompts submitted through it (their texts).
export function followUps(on: On) {
  const submitted: Array<string> = [];

  on("turn.complete", () => ({ text: "" }));

  on("prompt.submit", (_$, e) => {
    submitted.push(String(e.text));

    return { text: String(e.text) };
  });

  return submitted;
}

// A main-loop `turn.complete` that ended with an answer; `extra` adds or overrides fields (an `agentId`).
export const answered = (turnId: string, answer: string, extra: Record<string, unknown> = {}) => ({ turnId, reason: "answer", answer, durationMs: 1, isAborted: false, ...extra });

export const user = (text: string): Msg => ({ role: "user", text, toolUses: [] });

export const step = { turnId: "t1", index: 0, model: "claude-opus-5-5", effort: "high", messageCount: 1 };

export const easy = { type: "score", score: 0.2, probabilities: { "0": 0.85, "1": 0.1, "2": 0.05, "3": 0 }, confidence: 0.8 };

// A Jev score answer; a mechanical (noul) answer.
export const scored = (score: number, confidence = 0.9) => ({ type: "score", score, probabilities: {}, confidence });
export const mech = (p: number) => ({ type: "noul", noul: p });
/**
 * A fake Jev answering by question id; a question not listed gets the neutral answer.
 *
 * @param answers - The answers by question id.
 * @returns The fake.
 */
export const byId = (answers: Record<string, Record<string, unknown>>): Jev => (q) => answers[q.id];
/**
 * The ids of the questions asked so far, in call order.
 *
 * @param sent - The questions the fake saw.
 * @returns Their ids.
 */
export const ids = (sent: Array<Asked>) => sent.map((q) => q.id);
/**
 * The parsed `state` of the i-th question asked.
 *
 * @param sent - The questions the fake saw.
 * @param i - The question's index in `sent`.
 * @returns The state object.
 */
export const stateOf = (sent: Array<Asked>, i: number) => JSON.parse(sent[i].state) as { request: string; previous_reply?: string; effort?: string; delta?: Array<Record<string, unknown>> };

/**
 * A fake Jev answering by question id, one answer set per request call (one `askJev`) in call order.
 *
 * @param rounds - One answer set per call, by question id; the last repeats, and a number is an HTTP error status for
 * that whole call.
 * @returns The fake.
 */
export const inOrder = (...rounds: Array<Record<string, Record<string, unknown>> | number>): Jev => (q) => {
  const round = rounds[Math.min(q.call, rounds.length - 1)];

  return typeof round === "number" ? round : round[q.id];
};

export async function drain(stream: AsyncGenerator<unknown, unknown>) {
  const chunks: Array<Chunk> = [];

  for (;;) {
    const n = await stream.next();

    if (n.done) {
      return { chunks, result: n.value };
    }

    chunks.push(n.value as Chunk);
  }
}

export function claudeBeneath(on: On, seen: Array<unknown>) {
  on("turn.step", async function*(_$, e) {
    seen.push(e);

    yield { kind: "text", index: 0, text: "from claude" };

    yield { kind: "stop", stopReason: "end_turn", usage: null };

    return { turnId: e.turnId, index: e.index, answer: "from claude", toolUses: [], stopReason: "end_turn", usage: null };
  });
}

/**
 * Captures the debug effort line and returns a runner of one step 0 (a fresh turn id each call, Claude beneath) that
 * reports the chosen effort and its source (`jev`, `mechanical`, `fallback`; `jev` also for "jev unavailable").
 *
 * @param on - The test's `on`; call before the test's first `$` call.
 * @returns The runner: `over` changes the step (`model`, session `effort`); `effort` is the chosen level, or
 * `"unchanged"` when Jev gave none. Opus/Sonnet estimate every turn; Haiku/Fable hold the first turn's estimate until
 * the next `session.start`.
 */
export function effortOf(on: On) {
  const logged: Array<string> = [];

  on("ui.log", (_$, e) => (logged.push(String(e.text)), { value: undefined }));

  claudeBeneath(on, []);

  let n = 0;

  return async ($: Runner, over: Partial<typeof step> = {}) => {
    const before = logged.length;

    await drain($.turn.step({ ...step, turnId: `e${n++}`, ...over }));

    // Only what this step logged: an earlier step's line must not answer for a step that logged none.
    let m: RegExpExecArray | null = null;

    for (const line of logged.slice(before)) {
      m = /→ (\S+) · (\w+)/.exec(line) ?? m;
    }

    return { effort: m?.[1], source: m?.[2] };
  };
}

export const toolId = (chunks: Array<Chunk>) => (chunks.find((c) => c.kind === "tool")?.id as string | undefined) ?? "";

export const decision = async ($: Runner, input: Record<string, unknown>) => ((await $.tool.check(input)) as { decision?: string }).decision;

/** The `session.start` input of every test that starts a session. */
export const START = { source: "startup", cwd: CWD, surface: "terminal", isInteractive: true };

/**
 * The stub `session.start` needs beneath jevfort: the event's end.
 *
 * @param on - The test's `on`.
 */
export function sessionStubs(on: On): void {
  on("session.start", async () => ({ cwd: CWD }));
}

/** The band above the prompt as the terminal raises it (`ui.render`, component `AbovePrompt`). */
export const BAND = { plugin: "jevfort", component: "AbovePrompt", props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns: 80 }, surface: "terminal" };
/** What a hook beneath jevfort draws in the band: seen when jevfort passes. */
export const BENEATH = { type: "Text", props: {}, children: ["beneath"] };

/** The part of a mounted site the band helpers read. */
export type Site = { find(q: { type?: string; text?: string | RegExp; key?: string }): Promise<{ props: Record<string, unknown> } | undefined> };

/**
 * The props of the band's Text for one effort level.
 *
 * @param ui - The mounted band.
 * @param level - The effort level.
 * @returns Its props (`bold`, `color`, `dimColor`), or `undefined` when not drawn.
 */
export const levelProps = async (ui: Site, level: string) => (await ui.find({ type: "Text", text: new RegExp(`^${level} $`) }))?.props;

/**
 * The label of the band's Auto button.
 *
 * @param ui - The mounted band.
 * @returns The label, or `undefined` when not drawn.
 */
export const autoLabel = async (ui: Site) => (await ui.find({ type: "Button", key: "auto" }))?.props.label;
