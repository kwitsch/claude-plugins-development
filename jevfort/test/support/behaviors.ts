import type { EventResult, HookOf } from "claude-code";
import { drain, step } from "./turns.ts";
import type { On, Runner } from "./types.ts";
import { REQUEST_TOOL } from "./world.ts";
import type { Dict } from "./world.ts";

type Verdict = EventResult<"tool.check">;

type OverNext = { (e: Dict): Dict | Promise<Dict>; signal: AbortSignal };

/** A test's hook ahead of a stub: loosely typed, as it is registered under any event name. */
export type Over = ($: Runner, e: Dict, next: OverNext) => Dict | Promise<Dict>;

type AnyOn = (event: string, ...rest: [Over] | [Dict, Over]) => ReturnType<On>;

/**
 * Wraps a tool-call override for events beneath the request tool: the request tool goes on to the fake Jev, any other
 * call is answered by `fn`.
 *
 * @param fn - The answer for every call that is not the request tool's.
 * @returns The override to hand to the `over` of `setup`.
 */
export const below = (fn: Over): Over => (a, e, next) => (e["tool"] === REQUEST_TOOL ? next(e) : fn(a, e, next));

/**
 * A `tool.check` stub that gives Claude Code's verdict `answer` for every call but the request tool's: the engine
 * checks the mod's own `$.tool.call` too, and a verdict other than allow would stop its request to Jev.
 *
 * @param answer - The verdict beneath the mod.
 * @returns The stub for `on("tool.check", ...)`.
 */
export const beneathCheck = (answer: Verdict): HookOf<"tool.check"> => (_$, e) => (e.tool === REQUEST_TOOL ? { decision: "allow" } : answer);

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
  const overrides = new Map<string, Over>();
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion, quality/no-chained-type-assertions -- the event name is a runtime string here, which no overload of the kit's `on` takes; the overloads are correlated with their hook types
  const raw = testOn as unknown as AnyOn;

  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the wrapper stands in for the kit's overloaded `on`
  const on = ((event: string, ...rest: [Over] | [Dict, Over]) => {
    const fn = rest.length === 1 ? rest[0] : rest[1];

    if (fn.constructor.name === "AsyncGeneratorFunction") {
      return raw(event, ...rest);
    }

    const wrapped: Over = (a, e, next) => {
      const over = overrides.get(event);

      return over ? over(a, e, Object.assign((x: Dict) => fn(a, x, next), { signal: next.signal })) : fn(a, e, next);
    };

    return rest.length === 1 ? raw(event, wrapped) : raw(event, rest[0], wrapped);
  }) as On;

  const over = (event: string, fn: Over) => {
    if (!wrapMocks && /^(clock|store)\./.test(event)) {
      throw new Error(`over("${event}") needs the wrapMocks option: that stub belongs to a kit mock`);
    }

    overrides.set(event, fn);
  };

  return { on, mockOn: wrapMocks ? on : testOn, over };
}

export function followUps(on: On) {
  const submitted: Array<string> = [];

  on("turn.complete", () => ({ text: "" }));

  on("prompt.submit", (_$, e) => {
    submitted.push(String(e.text));

    return { text: String(e.text) };
  });

  return submitted;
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

    let m: RegExpExecArray | null = null;

    for (const line of logged.slice(before)) {
      m = /→ (\S+) · (\w+)/.exec(line) ?? m;
    }

    return { effort: m?.[1], source: m?.[2] };
  };
}
