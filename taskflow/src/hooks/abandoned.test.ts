import { expect, it } from "vitest";
import { register } from "./register.ts";

const GET_ENVIRONMENT = "mcp__taskflow__get-environment";
const CHECK_FILE = "mcp__taskflow__check-file";
const ALL_FALSE = { graphmind: false, ponytail: false, coderabbit: false, chisle: false, advisor: false };

type FakeStat = { kind: string; size?: number | string };

type FakeFs = { exists: () => Promise<boolean>; read: () => Promise<string>; stat: () => Promise<FakeStat> };

type ToolInput = { tool: string; path?: unknown; lenses?: unknown };

function fakeEngine(fs: FakeFs) {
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

type ToolHook = (...args: Array<unknown>) => Promise<{ result?: string; deny?: string }>;

function toolCallHook() {
  const hooks = new Map<string, ToolHook>();

  register((event: string, hook: ToolHook) => void hooks.set(event, hook));

  return (...args: [object, ToolInput, AbortSignal]) => hooks.get("tool.call")?.(args[0], args[1], Object.assign(async () => ({}), { signal: args[2] }));
}

it("an abandoned get-environment call answers a refusal and caches nothing: the next call probes again", async () => {
  const call = toolCallHook();
  let existsCalls = 0;

  const exists = async () => {
    existsCalls += 1;

    return false;
  };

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

  const before = existsCalls;

  expect(before).toBeGreaterThan(0);

  expect(await call($, { tool: GET_ENVIRONMENT }, new AbortController().signal)).toEqual({ result: JSON.stringify(ALL_FALSE) });

  expect(existsCalls).toBeGreaterThan(before);
});

it("an abandoned check-file call answers a refusal", async () => {
  const $ = fakeEngine({ exists: async () => true, read: async () => "## Lens: a\n", stat: async () => ({ kind: "file", size: 11 }) });
  const ctl = new AbortController();

  ctl.abort();

  expect(await toolCallHook()($, { tool: CHECK_FILE, path: "/s/x.md", lenses: true }, ctl.signal)).toEqual({ deny: "check-file: the call was abandoned" });
});

it("without a numeric stat size nothing is read and the call is refused", async () => {
  const live = new AbortController().signal;
  const stats: Array<FakeFs["stat"]> = [async () => ({ kind: "file" }), async () => ({ kind: "file", size: "9" })];

  for (const stat of stats) {
    let reads = 0;

    const read = async () => {
      reads += 1;

      return "x";
    };

    const $ = fakeEngine({ exists: async () => true, read, stat });

    for (const lenses of [true, false]) {
      expect(await toolCallHook()($, { tool: CHECK_FILE, path: "/s/a.md", lenses }, live)).toEqual({ deny: "check-file: file size unknown" });
    }

    expect(reads).toBe(0);
  }
});
