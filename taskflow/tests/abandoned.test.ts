// Drives the tool.call hook of src/hooks/register.ts directly, outside the engine: an abandoned dispatch (an aborted
// signal) and a stat without a numeric size cannot be fired from a mod test, so they stay here, vitest only. The rest of
// the mod's tests are claude-tests/register.test.ts.
import { expect, it, vi } from "vitest";
import { register } from "../src/hooks/register.ts";
import type { Engine } from "../src/hooks/types.ts";

/** The full name of the environment tool. */
const GET_ENVIRONMENT = "mcp__taskflow__get-environment";
/** The full name of the file-check tool. */
const CHECK_FILE = "mcp__taskflow__check-file";
/** What get-environment answers in an empty world. */
const ALL_FALSE = { jevApi: false, graphmind: false, ponytail: false, coderabbit: false, chisle: false, advisor: false };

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
    session: { cwd: async () => "/proj", id: async () => "s1", messages: async () => [] },
    process: { run: async () => ({ exitCode: 1, stdout: "", stderr: "" }) },
    clock: { after: () => ({ cancel() {} }) },
    ui: { log: () => undefined },
    model: { complete: async () => ({ isAnswered: false, reason: "unused" }) },
  };
}

/**
 * Registers the module on a fresh hook table and returns its `tool.call` hook.
 *
 * @returns The hook, called with the fake engine, the input and a `next` carrying the abort signal.
 */
function toolCallHook() {
  const hooks = new Map<string, (...args: Array<unknown>) => Promise<unknown>>();

  // oxlint-disable-next-line quality/no-chained-type-assertions -- test double: only the engine members this test reaches are faked
  register(((event: string, hook: (...args: Array<unknown>) => Promise<unknown>) => void hooks.set(event, hook)) as unknown as Parameters<typeof register>[0]);

  return (...args: [Engine, Record<string, unknown>, AbortSignal]) => hooks.get("tool.call")?.(args[0], args[1], Object.assign(async () => ({}), { signal: args[2] }));
}

it("an abandoned get-environment call answers a refusal and caches nothing: the next call probes again", async () => {
  const call = toolCallHook();
  const exists = vi.fn<() => Promise<boolean>>(async () => false);

  const $ = fakeEngine({
    exists,
    read: async () => "",
    stat: async () => {
      throw new Error("ENOENT");
    },
  });

  const ctl = new AbortController();

  ctl.abort();

  expect(await call($, { tool: GET_ENVIRONMENT }, ctl.signal)).toEqual({ deny: "get-environment: the call was abandoned" });

  const before = exists.mock.calls.length;

  expect(before).toBeGreaterThan(0);

  expect(await call($, { tool: GET_ENVIRONMENT }, new AbortController().signal)).toEqual({ result: JSON.stringify(ALL_FALSE) });

  expect(exists.mock.calls.length).toBeGreaterThan(before);
});

it("an abandoned check-file call answers a refusal", async () => {
  const $ = fakeEngine({ exists: async () => true, read: async () => "## Lens: a\n", stat: async () => ({ kind: "file", size: 11 }) });
  const ctl = new AbortController();

  ctl.abort();

  expect(await toolCallHook()($, { tool: CHECK_FILE, path: "/s/x.md", lenses: true }, ctl.signal)).toEqual({ deny: "check-file: the call was abandoned" });
});

it("without a numeric stat size nothing is read and the call is refused", async () => {
  const live = new AbortController().signal;
  // The engine may omit size (or answer a non-number) at runtime; the typed fake reaches that only through unknown.
  // oxlint-disable-next-line quality/no-chained-type-assertions -- test double: only the engine members this test reaches are faked
  const stats = [async () => ({ kind: "file" }), async () => ({ kind: "file", size: "9" })] as unknown as Array<Engine["fs"]["stat"]>;

  for (const stat of stats) {
    const read = vi.fn<() => Promise<string>>(async () => "x");
    const $ = fakeEngine({ exists: async () => true, read, stat });

    for (const lenses of [true, false]) {
      expect(await toolCallHook()($, { tool: CHECK_FILE, path: "/s/a.md", lenses }, live)).toEqual({ deny: "check-file: file size unknown" });
    }

    expect(read).not.toHaveBeenCalled();
  }
});
