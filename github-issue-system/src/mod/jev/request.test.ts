import { expect, it } from "vitest";
import { JEV_TIMEOUT_S, JEV_TOOL, jevInput, ownJevCheck } from "./request.ts";

it("pins jev-api's tool name and the 8 s deadline", () => {
  expect(JEV_TOOL).toBe("mcp__plugin_jev-api_jev__request");
  expect(JEV_TIMEOUT_S).toBe(8);
});

it("jevInput adds the deadline and the overflow mode", () => {
  const questions = [{ type: "choice" as const, instructions: "i", criteria: { a: "x", b: "y" } }];

  expect(jevInput("s", questions)).toEqual({ state: "s", timeout: 8, overflow: "error", questions });
});

it("github-issue-system's own call of jev-api's request becomes allow over a bare ask", () => {
  expect(ownJevCheck("github-issue-system", { decision: "ask" })).toEqual({ decision: "allow", reason: "github-issue-system: its own jev-api request" });
});

it("a rule's ask, a deny and an allow beneath stay as they are for the own call", () => {
  const rule = { decision: "ask", rule: "mcp__plugin_jev-api_jev__request" };
  const allow = { decision: "allow", reason: "settings" };

  expect(ownJevCheck("github-issue-system", rule)).toBe(rule);
  expect(ownJevCheck("github-issue-system", { decision: "deny" })).toEqual({ decision: "deny" });
  expect(ownJevCheck("github-issue-system", allow)).toBe(allow);
});

for (const plugin of ["decide", "taskflow", undefined]) {
  it(`a call of jev-api's request from ${plugin ?? "no origin (a model call)"} keeps its bare ask`, () => {
    expect(ownJevCheck(plugin, { decision: "ask" })).toEqual({ decision: "ask" });
  });
}
