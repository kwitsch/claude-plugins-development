import { expect, test } from "claude-code/testing";
import type { Engine, mock } from "claude-code/testing";
import type { ToolCallArgs, ToolCallInput } from "claude-code";
import { REROUTE_TARGET } from "./reroute.ts";

type On = Parameters<typeof mock.clock>[0];

async function seen(call: ToolCallArgs, $: Engine, on: On): Promise<ToolCallInput | undefined> {
  let got: ToolCallInput | undefined;

  on("tool.call", (_$, e) => {
    got = e;

    return { result: "ok" };
  });

  const r = await $.tool.call(call);

  expect(r).toMatchObject({ result: "ok" });

  return got;
}

test("an Agent call to claude-code-guide runs as the expert, keeping its other arguments", async ($, on) => {
  const got = await seen({ tool: "Agent", subagent_type: "claude-code-guide", description: "D", prompt: "P", model: "haiku" }, $, on);

  expect(got).toMatchObject({ tool: "Agent", subagent_type: REROUTE_TARGET, description: "D", prompt: "P", model: "haiku" });
});

for (const spelling of ["Claude Code Guide", "CLAUDE_CODE_GUIDE", " claude-code-guide ", "__claude_code--guide__"]) {
  test(`the spelling ${JSON.stringify(spelling)} is rerouted`, async ($, on) => {
    const got = await seen({ tool: "Agent", subagent_type: spelling, description: "D", prompt: "P" }, $, on);

    expect(got).toMatchObject({ subagent_type: REROUTE_TARGET });
  });
}

for (const other of ["general-purpose", "Explore", REROUTE_TARGET, "claude-code-guide-x", "", undefined]) {
  test(`the type ${JSON.stringify(other) ?? "undefined"} passes untouched`, async ($, on) => {
    const call: ToolCallArgs = { tool: "Agent", subagent_type: other, description: "D", prompt: "P" };

    const got = await seen(call, $, on);

    expect(got).toEqual({ ...call, tool_use_id: got?.tool_use_id });
  });
}

test("a call of another tool is not touched", async ($, on) => {
  const got = await seen({ tool: "Bash", command: "echo claude-code-guide" }, $, on);

  expect(got).toMatchObject({ tool: "Bash", command: "echo claude-code-guide" });
});
