// Mod tests of the claude-code-guide reroute (src/hooks/register.ts) on the vitest plugin (vitest.config.ts) and,
// unchanged, under `claude plugin test` on the built plugin. The built register.js registers one event, tool.call with
// the matcher { tool: ["Agent", "Task"] }.
import { expect, test } from "claude-code/testing";
import type { mock, TestApi } from "claude-code/testing";

/** The test's `$`, taken from the kit's own types. */
type Runner = TestApi;

/** The test's `on`, taken from the kit's own types. */
type On = Parameters<typeof mock.clock>[0];

/** What the agent type of the call is rewritten to. */
const TARGET = "cc-knowledge:claude-code-expert";

/** Runs one call through the hook and returns the input the rest of the chain (the stub) received. */
async function seen(call: Record<string, unknown>, $: Runner, on: On): Promise<Record<string, unknown>> {
  let got: Record<string, unknown> = {};

  on("tool.call", (_$: unknown, e: Record<string, unknown>) => {
    got = e;

    return { result: "ok" };
  });

  const r = (await $.tool.call(call)) as { result?: unknown };

  expect(r.result).toBe("ok");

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

// every separator/case spelling normalizes to the guide (normalize: lowercase, runs of non-alphanumerics to "-", trimmed)
for (const spelling of ["Claude Code Guide", "CLAUDE_CODE_GUIDE", " claude-code-guide ", "__claude_code--guide__"]) {
  test(`the spelling ${JSON.stringify(spelling)} is rerouted`, async ($, on) => {
    const got = await seen({ tool: "Agent", subagent_type: spelling, description: "D", prompt: "P" }, $, on);

    expect(got.subagent_type).toBe(TARGET);
  });
}

// loop-safe: the target itself and look-alikes pass unchanged; a missing or non-string type too
for (const other of ["general-purpose", "Explore", TARGET, "claude-code-guide-x", "", undefined, null, 7]) {
  test(`the type ${JSON.stringify(other) ?? "undefined"} passes untouched`, async ($, on) => {
    const call = { tool: "Agent", subagent_type: other, description: "D", prompt: "P" };

    const got = await seen(call, $, on);

    // the engine adds a `tool_use_id` to a `$.tool.call` input (the kit does not mint one): everything else stays as sent
    expect(got).toEqual({ ...call, tool_use_id: got.tool_use_id });
  });
}

test("a call of another tool is not touched", async ($, on) => {
  const got = await seen({ tool: "Bash", command: "echo claude-code-guide", subagent_type: "claude-code-guide" }, $, on);

  expect(got).toMatchObject({ tool: "Bash", command: "echo claude-code-guide", subagent_type: "claude-code-guide" });
});
