import { describe, expect, it } from "vitest";
import { parseAnswers, toolText } from "./answer.ts";

const choice = (choiceName: string, probabilities: Record<string, number>) => ({ type: "choice", confidence: 0.5, choice: choiceName, probabilities });

describe("parseAnswers", () => {
  const ok = [choice("done", { done: 0.9, info: 0.1 }), { type: "noul", noul: 0.3 }];

  it("reads a well-formed array in order", () => {
    expect(parseAnswers(JSON.stringify(ok), ["choice", "noul"])).toEqual([
      { type: "choice", choice: "done", probabilities: { done: 0.9, info: 0.1 } },
      { type: "noul", noul: 0.3 },
    ]);
  });

  it.each([
    { name: "not JSON", text: "oops" },
    { name: "an object, not an array", text: JSON.stringify({ a: 1 }) },
    { name: "one answer too few", text: JSON.stringify([ok[0]]) },
    { name: "a type mismatch", text: JSON.stringify([ok[1], ok[0]]) },
    { name: "a choice not among its probabilities", text: JSON.stringify([choice("x", { done: 1 }), ok[1]]) },
    { name: "a probability over 1", text: JSON.stringify([choice("done", { done: 1.2 }), ok[1]]) },
    { name: "a noul that is a string", text: JSON.stringify([ok[0], { type: "noul", noul: "0.3" }]) },
  ])("$name is no answer", ({ text }) => {
    expect(parseAnswers(text, ["choice", "noul"])).toBeUndefined();
  });
});

describe("toolText", () => {
  it.each([
    { name: "a deny", r: { deny: "no tool named x" }, want: { error: "no tool named x" } },
    { name: "an MCP text", r: { result: [{ type: "text", text: "[1]" }], text: "[1]" }, want: { text: "[1]" } },
    { name: "text parts only", r: { result: [{ type: "text", text: "[2]" }] }, want: { text: "[2]" } },
    { name: "a string result", r: { result: "[3]" }, want: { text: "[3]" } },
    { name: "an error", r: { result: "bad", isError: true }, want: { error: "bad" } },
    { name: "an empty result", r: { result: "" }, want: { error: "no result" } },
    { name: "no object", r: undefined, want: { error: "no result" } },
  ])("$name", ({ r, want }) => {
    expect(toolText(r)).toEqual(want);
  });
});
