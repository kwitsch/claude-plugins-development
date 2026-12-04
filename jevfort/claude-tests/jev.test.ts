import { expect, test } from "claude-code/testing";
import { byId, ids, mech, scored } from "./answers.js";
import { beneathCheck, claudeBeneath } from "./behaviors.js";
import { SINGLE_TOOLS } from "./constants.js";
import { asRecord } from "./records.js";
import { setup } from "./setup.js";
import { drain, step, user } from "./turns.js";
import type { Runner } from "./types.js";
import { REQUEST_TOOL } from "./world.js";

const jev = (name: string) => ({ name, description: name, mcp: true });

async function stepWith($: Runner, on: Parameters<typeof setup>[0], tools: ReadonlyArray<string>) {
  const { sent, calls } = setup(on, { messages: [user("add a retry")], jev: byId({ effort: scored(1.6), mechanical: mech(0.1) }), tools: tools.map(jev) });
  const seen: Array<{ effort?: string }> = [];

  claudeBeneath(on, seen);

  await drain($.turn.step(step));

  return { sent, calls, effort: seen[0]?.effort };
}

test("the needed tool is jev-api's request: a listing with it lets step 0 ask Jev", async ($, on) => {
  const { sent, effort } = await stepWith($, on, [REQUEST_TOOL]);

  expect(ids(sent)).toEqual(["effort", "mechanical"]);
  expect(effort).toBe("medium");
});

test("nothing is missing when request is listed among other tools", async ($, on) => {
  expect((await stepWith($, on, ["Bash", REQUEST_TOOL])).effort).toBe("medium");
});

for (
  const [name, tools] of [
    ["the removed single-question tools alone are not enough: Jev is missing", SINGLE_TOOLS.map((t) => t.name)],
    ["jev-api 0.6's batch alone is not enough: Jev is missing", ["mcp__jev-api__batch"]],
    ["an empty listing misses request", []],
    ["a similar name misses request", ["mcp__other__request", "request", "mcp__jev-api__requests"]],
  ] as const
) {
  test(name, async ($, on) => {
    const { calls, effort } = await stepWith($, on, tools);

    expect(calls()).toBe(0);
    expect(effort).toBe("high");
  });
}

const SCRATCH = "/tmp/claude-1000/-proj/sid-1/scratchpad/x.md";

async function writeDecision($: Runner, on: Parameters<typeof setup>[0], tools: Array<string>) {
  setup(on, { messages: [], jev: () => undefined, tools: tools.map(jev) });

  on("tool.check", beneathCheck({ decision: "ask" }));

  return asRecord(await $.tool.check({ tool: "Write", input: { file_path: SCRATCH }, tool_use_id: "toolu_jm" }))["decision"];
}

test("jevMissing: with request listed the scratchpad write is allowed", async ($, on) => {
  expect(await writeDecision($, on, [REQUEST_TOOL])).toBe("allow");
});

for (const tools of [[], SINGLE_TOOLS.map((t) => t.name), ["mcp__jev-api__batch"], ["mcp__other__request", "request", "mcp__jev-api__requests"]]) {
  test(`jevMissing: the scratchpad write stays ask with [${tools.join(", ")}]`, async ($, on) => {
    expect(await writeDecision($, on, tools)).toBe("ask");
  });
}
