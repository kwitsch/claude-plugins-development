import { describe, expect, it } from "vitest";
import { askInput, HEADER, mdPaths, readAnswers } from "./dialog.ts";
import type { OpenQuestion } from "./options.ts";

const Q: OpenQuestion = { id: "q1", question: "Which way?", options: [{ label: "A", text: "keep it" }, { label: "B", text: "drop it" }] };

describe("askInput and readAnswers", () => {
  it("builds one single-choice question per open question under the Decision chip", () => {
    expect(askInput([Q])).toEqual({ questions: [{ question: "Which way?", header: HEADER, multiSelect: false, options: [{ label: "A", description: "keep it" }, { label: "B", description: "drop it" }] }] });
    expect(HEADER.length <= 12).toBe(true);
  });

  it("maps a picked label to its option text and keeps the user's own words", () => {
    expect(readAnswers([Q], { answers: { "Which way?": "B" } })).toEqual([{ question: "Which way?", answer: "B: drop it" }]);
    expect(readAnswers([Q], { answers: { "Which way?": "neither, rename it" } })).toEqual([{ question: "Which way?", answer: "neither, rename it" }]);
  });

  it("no answers object or no answer for any question is no answer", () => {
    expect(readAnswers([Q], undefined)).toBeUndefined();
    expect(readAnswers([Q], { answers: {} })).toBeUndefined();
  });
});

describe("mdPaths", () => {
  it("finds absolute .md paths in order, without duplicates or .. segments", () => {
    expect(mdPaths("The plan is at /home/u/repo/.taskflow/plan.md. See `/a/b.md` and /a/b.md, not /a/../c.md or docs/x.md.")).toEqual(["/home/u/repo/.taskflow/plan.md", "/a/b.md"]);
  });
});
