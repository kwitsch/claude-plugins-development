import { describe, expect, it } from "vitest";
import { advisorDecisions, advisorPrompt, choiceRequest, DECIDE_TOP, deciderDecisions, deciderPrompt, jevDecisions } from "./decisions.ts";
import type { OpenQuestion } from "./questions.ts";
import type { JevAnswer } from "./verdict.ts";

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
    expect(jevDecisions([pick("o2", { o1: 0.1, o2: DECIDE_TOP + 0.05 })], [Q1])).toEqual([{ question: "Which way?", answer: "B: drop it", by: "jev" }]);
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

describe("tier 1: the advisor model", () => {
  it("the prompt lists every question with its option keys", () => {
    const p = advisorPrompt("Task.", "Excerpt.", [Q1]);

    expect(p).toContain("q1: Which way?\n  o1: A: keep it\n  o2: B: drop it");
    expect(p).toContain("{\"answers\":[{\"id\":\"<question id>\",\"option\":\"<option key such as o1>\"}]}");
  });

  it("takes only asked ids with offered option keys", () => {
    const text = "Here: {\"answers\":[{\"id\":\"q1\",\"option\":\"o2\"},{\"id\":\"q2\",\"option\":\"o7\"},{\"id\":\"q9\",\"option\":\"o1\"}]}";

    expect(advisorDecisions(text, [Q1, Q2])).toEqual([{ question: "Which way?", answer: "B: drop it", by: "advisor model" }, undefined]);
  });

  it("no JSON is no decision", () => {
    expect(advisorDecisions("I would keep it.", [Q1])).toEqual([undefined]);
  });
});

describe("tier 2: the decider agent", () => {
  it("the prompt is the JSON object of the agent definition", () => {
    const p: unknown = JSON.parse(deciderPrompt("Task.", "Excerpt.", [Q1]));

    expect(p).toEqual({ content: ["User task: Task.", "Open point in the assistant's last answer: Excerpt."], questions: [{ id: "q1", question: "Which way?", options: ["A: keep it", "B: drop it"] }] });
  });

  it("takes an option text or free text per asked id", () => {
    const text = "[{\"id\":\"q1\",\"answer\":\"B: drop it\",\"reason\":\"smaller\"},{\"id\":\"q2\",\"answer\":\"call it w\",\"reason\":\"none fits\"}]";

    expect(deciderDecisions(text, [Q1, Q2])).toEqual([
      { question: "Which way?", answer: "B: drop it", by: "decider agent" },
      { question: "Which name?", answer: "call it w", by: "decider agent" },
    ]);
  });

  it("an empty answer, a missing id or no JSON is no decision", () => {
    expect(deciderDecisions("[{\"id\":\"q1\",\"answer\":\" \"}]", [Q1])).toEqual([undefined]);
    expect(deciderDecisions("[{\"id\":\"q2\",\"answer\":\"x\"}]", [Q1])).toEqual([undefined]);
    expect(deciderDecisions("I pick B.", [Q1])).toEqual([undefined]);
  });
});
