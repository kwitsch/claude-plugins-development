import { expect, test } from "claude-code/testing";
import { byId, ids, mech, scored } from "../../test/support/answers.ts";
import { beneathCheck, claudeBeneath } from "../../test/support/behaviors.ts";
import { SINGLE_TOOLS } from "../../test/support/constants.ts";
import { asRecord } from "../../test/support/records.ts";
import { setup } from "../../test/support/setup.ts";
import { drain, step, user } from "../../test/support/turns.ts";
import type { Runner } from "../../test/support/types.ts";
import { REQUEST_TOOL } from "../../test/support/world.ts";

const jev = (name: string) => ({ name, description: name, mcp: true });

const OLD_REQUEST = ["mcp__jev-api", "request"].join("__");

const SIMILAR = ["mcp__other__request", "request", `${REQUEST_TOOL}s`, "mcp__plugin_jev-api_http__request"];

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
    ["jev-api 0.7's hook tool alone is not enough: Jev is missing", [OLD_REQUEST]],
    ["an empty listing misses request", []],
    ["a similar name misses request", SIMILAR],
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

for (const tools of [[], SINGLE_TOOLS.map((t) => t.name), ["mcp__jev-api__batch"], [OLD_REQUEST], SIMILAR]) {
  test(`jevMissing: the scratchpad write stays ask with [${tools.join(", ")}]`, async ($, on) => {
    expect(await writeDecision($, on, tools)).toBe("ask");
  });
}

test("jevfort's own request call survives a bare ask beneath (the real engine checks it under test:plugin)", async ($, on) => {
  const { calls } = setup(on, { messages: [user("add a retry")], jev: byId({ effort: scored(1.6), mechanical: mech(0.1) }) });
  const seen: Array<{ effort?: string }> = [];

  on("tool.check", () => ({ decision: "ask" }));

  claudeBeneath(on, seen);

  await drain($.turn.step(step));

  expect(calls()).toBe(1);
  expect(seen[0]?.effort).toBe("medium");
});

function listings(on: Parameters<typeof setup>[0], tools: Array<string>) {
  const { clock, over } = setup(on, { messages: [], jev: () => undefined, tools: tools.map(jev) });
  let listed = 0;

  over("tool.list", (_$, e, next) => {
    listed++;

    return next(e);
  });

  on("tool.check", beneathCheck({ decision: "ask" }));

  return { clock, listed: () => listed };
}

const writeCheck = ($: Runner) => $.tool.check({ tool: "Write", input: { file_path: SCRATCH }, tool_use_id: "toolu_ttl" });

test("a listing without jev-api's request is listed again after 5000 ms, not at 4999 ms", async ($, on) => {
  const { clock, listed } = listings(on, []);

  await writeCheck($);

  expect(listed()).toBe(1);

  await clock.advance(4999);

  await writeCheck($);

  expect(listed()).toBe(1);

  await clock.advance(1);

  await writeCheck($);

  expect(listed()).toBe(2);
});

test("a listing with jev-api's request is not listed again within the turn", async ($, on) => {
  const { clock, listed } = listings(on, [REQUEST_TOOL]);

  await writeCheck($);

  await clock.advance(60_000);

  await writeCheck($);

  expect(listed()).toBe(1);
});
