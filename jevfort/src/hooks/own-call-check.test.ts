import { expect, it } from "vitest";
import { JEV_REQUEST } from "./jev/tools.ts";
import { register } from "./register.ts";

type Verdict = { decision: string; reason?: string; rule?: string };

type CheckHook = (...args: Array<unknown>) => Promise<Verdict>;

const $ = { tool: { list: async () => [{ name: JEV_REQUEST, description: "request", mcp: true }] }, clock: { now: async () => 0 } };

function checkHook(): CheckHook {
  const hooks = new Map<string, CheckHook>();

  const on = (event: string, ...rest: Array<CheckHook>) => {
    const hook = rest.at(-1);

    if (hook) {
      hooks.set(event, hook);
    }
  };

  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- test double: the overloaded `on` of the engine is faked by the one overload this test reaches
  register(on as Parameters<typeof register>[0], {});

  const hook = hooks.get("tool.check");

  if (!hook) {
    throw new Error("register added no tool.check hook");
  }

  return hook;
}

const check = (tool: string, beneath: Verdict, origin?: { plugin: string }) => checkHook()($, { tool, input: {} }, Object.assign(async () => beneath, { origin }));

it("jevfort's own call of jev-api's request becomes allow over a bare ask", async () => {
  expect(await check(JEV_REQUEST, { decision: "ask" }, { plugin: "jevfort" })).toEqual({ decision: "allow", reason: "jevfort: its own jev-api request" });
});

it("a rule's ask, a deny and an allow beneath stay as they are for jevfort's own call", async () => {
  const rule = { decision: "ask", rule: "mcp__plugin_jev-api_jev__request" };
  const allow = { decision: "allow", reason: "settings" };

  expect(await check(JEV_REQUEST, rule, { plugin: "jevfort" })).toEqual(rule);

  expect(await check(JEV_REQUEST, { decision: "deny" }, { plugin: "jevfort" })).toEqual({ decision: "deny" });

  expect(await check(JEV_REQUEST, allow, { plugin: "jevfort" })).toBe(allow);
});

for (const origin of [{ plugin: "taskflow" }, { plugin: "engine" }, undefined]) {
  it(`a call of jev-api's request from ${origin?.plugin ?? "no origin (a model call)"} keeps its bare ask`, async () => {
    expect(await check(JEV_REQUEST, { decision: "ask" }, origin)).toEqual({ decision: "ask" });
  });
}

it("jevfort's own call of another tool keeps its bare ask", async () => {
  expect(await check("mcp__other__request", { decision: "ask" }, { plugin: "jevfort" })).toEqual({ decision: "ask" });
});
