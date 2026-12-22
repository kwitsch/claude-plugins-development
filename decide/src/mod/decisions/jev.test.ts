import { describe, expect, it } from "vitest";
import type { JevAnswer } from "../jev/answer.ts";
import { thresholdsOf } from "../jev/thresholds.ts";
import type { OpenQuestion } from "../questions/options.ts";
import { choiceRequest, jevDecisions } from "./jev.ts";

const DECIDE_TOP = thresholdsOf(undefined).decideTop;
const Q1: OpenQuestion = { id: "q1", question: "Which way?", options: [{ label: "A", text: "keep it" }, { label: "B", text: "drop it" }] };
const Q2: OpenQuestion = { id: "q2", question: "Which name?", options: [{ label: "x", text: "x" }, { label: "y", text: "y" }, { label: "z", text: "z" }] };

const pick = (choice: string, probabilities: Record<string, number>): JevAnswer => ({ type: "choice", choice, probabilities });

describe("tier 0: jev", () => {
  it("asks one choice question per open question with the options as o1 … oN", () => {
    const r = choiceRequest("Task.", "Excerpt.", [Q1, Q2]);

    expect(r.questions.map((q) => Object.keys(q.criteria))).toEqual([
      ["o1", "o2"],
      ["o1", "o2", "o3"],
    ]);

    expect(r.questions[0]?.criteria["o2"]).toBe("B: drop it");
    expect(r.state).toContain("USER TASK:\nTask.");
  });

  it(`decides at ${DECIDE_TOP} for the chosen option; just under, or a choice that is not the highest, escalates`, () => {
    expect(jevDecisions([pick("o2", { o1: 0.1, o2: DECIDE_TOP })], [Q1])).toEqual([{ question: "Which way?", answer: "B: drop it", by: "jev" }]);
    expect(jevDecisions([pick("o2", { o1: 0.21, o2: DECIDE_TOP - 0.01 })], [Q1])).toEqual([undefined]);
    expect(jevDecisions([pick("o1", { o1: 0.05, o2: 0.95 })], [Q1])).toEqual([undefined]);
    expect(jevDecisions([pick("o1", { o1: DECIDE_TOP, o2: DECIDE_TOP })], [Q1])).toEqual([undefined]);
    expect(jevDecisions([pick("o1", { o1: 0.9, o2: 0.1 })], [Q1])[0]?.answer).toBe("A: keep it");
  });

  it("a choice outside the offered keys, a missing answer or a failed request escalates", () => {
    expect(jevDecisions([pick("o9", { o9: 1 })], [Q1])).toEqual([undefined]);
    expect(jevDecisions([], [Q1])).toEqual([undefined]);
    expect(jevDecisions(undefined, [Q1, Q2])).toEqual([undefined, undefined]);
  });
});
