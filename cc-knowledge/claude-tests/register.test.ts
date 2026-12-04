import { expect, test } from "claude-code/testing";
import type { mock, TestApi } from "claude-code/testing";

type Runner = TestApi;

// oxlint-disable-next-line quality/no-unsafe-dictionary-type -- the engine's open event data
type Call = Record<string, unknown>;

type On = Parameters<typeof mock.clock>[0];

const TARGET = "cc-knowledge:claude-code-expert";

async function seen(call: Call, $: Runner, on: On): Promise<Call> {
  let got: Call = {};

  on("tool.call", (_$: unknown, e: Call) => {
    got = e;

    return { result: "ok" };
  });

  const r = await $.tool.call(call);

  expect(r).toMatchObject({ result: "ok" });

  return got;
}

test("an Agent call to claude-code-guide runs as the expert, keeping its other arguments", async ($, on) => {
  const got = await seen({ tool: "Agent", subagent_type: "claude-code-guide", description: "D", prompt: "P", model: "haiku" }, $, on);

  expect(got).toMatchObject({ tool: "Agent", subagent_type: TARGET, description: "D", prompt: "P", model: "haiku" });
});

test("a Task call to claude-code-guide is rerouted too", async ($, on) => {
  const got = await seen({ tool: "Task", subagent_type: "claude-code-guide", description: "D", prompt: "P" }, $, on);

  expect(got).toMatchObject({ tool: "Task", subagent_type: TARGET });
});

for (const spelling of ["Claude Code Guide", "CLAUDE_CODE_GUIDE", " claude-code-guide ", "__claude_code--guide__"]) {
  test(`the spelling ${JSON.stringify(spelling)} is rerouted`, async ($, on) => {
    const got = await seen({ tool: "Agent", subagent_type: spelling, description: "D", prompt: "P" }, $, on);

    expect(got.subagent_type).toBe(TARGET);
  });
}

for (const other of ["general-purpose", "Explore", TARGET, "claude-code-guide-x", "", undefined, null, 7]) {
  test(`the type ${JSON.stringify(other) ?? "undefined"} passes untouched`, async ($, on) => {
    const call = { tool: "Agent", subagent_type: other, description: "D", prompt: "P" };

    const got = await seen(call, $, on);

    expect(got).toEqual({ ...call, tool_use_id: got.tool_use_id });
  });
}

test("a call of another tool is not touched", async ($, on) => {
  const got = await seen({ tool: "Bash", command: "echo claude-code-guide", subagent_type: "claude-code-guide" }, $, on);

  expect(got).toMatchObject({ tool: "Bash", command: "echo claude-code-guide", subagent_type: "claude-code-guide" });
});
