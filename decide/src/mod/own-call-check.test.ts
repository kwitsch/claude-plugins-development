import { expect, it } from "vitest";
import { ownJevCheck } from "./verdict.ts";

it("decide's own call of jev-api's request becomes allow over a bare ask", () => {
  expect(ownJevCheck("decide", { decision: "ask" })).toEqual({ decision: "allow", reason: "decide: its own jev-api request" });
});

it("a rule's ask, a deny and an allow beneath stay as they are for decide's own call", () => {
  const rule = { decision: "ask", rule: "mcp__plugin_jev-api_jev__request" };
  const allow = { decision: "allow", reason: "settings" };

  expect(ownJevCheck("decide", rule)).toBe(rule);
  expect(ownJevCheck("decide", { decision: "deny" })).toEqual({ decision: "deny" });
  expect(ownJevCheck("decide", allow)).toBe(allow);
});

for (const plugin of ["taskflow", "engine", undefined]) {
  it(`a call of jev-api's request from ${plugin ?? "no origin (a model call)"} keeps its bare ask`, () => {
    expect(ownJevCheck(plugin, { decision: "ask" })).toEqual({ decision: "ask" });
  });
}
