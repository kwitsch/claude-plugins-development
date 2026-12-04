import { expect, it } from "vitest";
import { TOOL_NAMES } from "./environment.ts";
import { register } from "./register.ts";
import type { Verdict } from "./types.ts";

type CheckHook = (...args: Array<unknown>) => Promise<Verdict>;

const JEV_REQUEST = "mcp__plugin_jev-api_jev__request";

function checkHook(): CheckHook {
  const hooks = new Map<string, CheckHook>();

  // oxlint-disable-next-line quality/no-chained-type-assertions, typescript/no-unsafe-type-assertion -- test double: only the hook registrar this test reaches is faked
  register(((event: string, hook: CheckHook) => void hooks.set(event, hook)) as unknown as Parameters<typeof register>[0]);

  const hook = hooks.get("tool.check");

  if (!hook) {
    throw new Error("register added no tool.check hook");
  }

  return hook;
}

const check = (tool: string, beneath: Verdict, origin?: { plugin: string }) => checkHook()({}, { tool, input: {} }, Object.assign(async () => beneath, { signal: new AbortController().signal, origin }));

it("the jev tool name is jev-api 0.8's MCP tool", () => {
  expect(TOOL_NAMES.jevApi).toBe(JEV_REQUEST);
});

it("taskflow's own call of jev-api's request becomes allow over a bare ask", async () => {
  expect(await check(JEV_REQUEST, { decision: "ask" }, { plugin: "taskflow" })).toEqual({ decision: "allow", reason: "taskflow: its own jev-api request" });
});

it("a rule's ask, a deny and an allow beneath stay as they are for taskflow's own call", async () => {
  const rule = { decision: "ask", rule: JEV_REQUEST };
  const allow = { decision: "allow", reason: "settings" };

  expect(await check(JEV_REQUEST, rule, { plugin: "taskflow" })).toEqual(rule);

  expect(await check(JEV_REQUEST, { decision: "deny" }, { plugin: "taskflow" })).toEqual({ decision: "deny" });

  expect(await check(JEV_REQUEST, allow, { plugin: "taskflow" })).toBe(allow);
});

for (const origin of [{ plugin: "jevfort" }, { plugin: "engine" }, undefined]) {
  it(`a call of jev-api's request from ${origin?.plugin ?? "no origin (a model call: planner, ci-monitor)"} keeps its bare ask`, async () => {
    expect(await check(JEV_REQUEST, { decision: "ask" }, origin)).toEqual({ decision: "ask" });
  });
}

it("taskflow's own call of another tool keeps its bare ask", async () => {
  expect(await check("mcp__other__request", { decision: "ask" }, { plugin: "taskflow" })).toEqual({ decision: "ask" });
});
