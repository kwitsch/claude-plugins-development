import { describe, expect, it } from "vitest";
import { advisorDecisions, advisorPrompt } from "./advisor.ts";
import type { OpenQuestion } from "../questions/options.ts";

const Q1: OpenQuestion = { id: "q1", question: "Which way?", options: [{ label: "A", text: "keep it" }, { label: "B", text: "drop it" }] };
const Q2: OpenQuestion = { id: "q2", question: "Which name?", options: [{ label: "x", text: "x" }, { label: "y", text: "y" }, { label: "z", text: "z" }] };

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
