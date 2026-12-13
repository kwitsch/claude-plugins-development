import { describe, expect, it } from "vitest";
import type { JevAnswer } from "../jev/answer.ts";
import { priorityOf, priorityRequest } from "./priority.ts";

const pick = (c: string, p: number): JevAnswer => ({ type: "choice", choice: c, probabilities: { high: c === "high" ? p : (1 - p) / 2, normal: c === "normal" ? p : (1 - p) / 2, low: c === "low" ? p : (1 - p) / 2 } });

describe("priorityRequest", () => {
  it("is pinned", () => {
    expect(priorityRequest({ title: "Fix crash", body: "It crashes." })).toEqual({
      state: "Fix crash\n\nIt crashes.",
      timeout: 8,
      overflow: "error",
      questions: [{ type: "choice", instructions: "How urgent is this GitHub issue for its repository?", criteria: { high: "a bug that breaks a main use or blocks other work", normal: "a regular bug or feature", low: "cosmetic, minor or nice-to-have" } }],
    });
  });

  it("cuts the state to 4000 code points", () => {
    expect(priorityRequest({ title: "t", body: "x".repeat(5000) }).state.length).toBe(4001);
  });
});

describe("priorityOf", () => {
  it("takes jev's choice at JEV_TOP and the rule below it", () => {
    expect(priorityOf({ kind: "enhancement" }, [pick("low", 0.7)])).toEqual({ level: "low", source: "jev" });
    expect(priorityOf({ kind: "enhancement" }, [pick("low", 0.69)])).toEqual({ level: "normal", source: "rule" });
  });

  it("falls back to high for a bug and normal for an enhancement", () => {
    expect(priorityOf({ kind: "bug" }, undefined)).toEqual({ level: "high", source: "rule" });
    expect(priorityOf({ kind: "enhancement" }, undefined)).toEqual({ level: "normal", source: "rule" });
  });

  it("an answer outside the levels falls back to the rule", () => {
    expect(priorityOf({ kind: "bug" }, [{ type: "choice", choice: "urgent", probabilities: { urgent: 0.9, low: 0.1 } }])).toEqual({ level: "high", source: "rule" });
  });
});
