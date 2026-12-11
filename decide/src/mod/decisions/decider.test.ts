import { describe, expect, it } from "vitest";
import { deciderDecisions, deciderPrompt } from "./decider.ts";
import type { OpenQuestion } from "../questions/options.ts";

const Q1: OpenQuestion = { id: "q1", question: "Which way?", options: [{ label: "A", text: "keep it" }, { label: "B", text: "drop it" }] };
const Q2: OpenQuestion = { id: "q2", question: "Which name?", options: [{ label: "x", text: "x" }, { label: "y", text: "y" }, { label: "z", text: "z" }] };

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
