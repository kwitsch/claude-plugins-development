import { readFileSync } from "node:fs";
import { URL } from "node:url";
import { describe, expect, it } from "vitest";
import { jevDecisions } from "../decisions/jev.ts";
import { judgeParagraphs } from "../judge/excerpt.ts";
import { readVerdict } from "../judge/verdict.ts";
import type { JevAnswer } from "./answer.ts";
import { thresholdsOf } from "./thresholds.ts";

type Recorded = { model: string; judged: Array<{ id: number; state: string; answers: Array<JevAnswer>; noul?: number }>; decisions: Array<{ best: number; choice: number; p: number }> };

const fixture = (name: string) => JSON.parse(readFileSync(new URL(`../../../test/fixtures/${name}`, import.meta.url), "utf8"));
const RECORDED: Recorded = fixture("jev-d1-2b.json");
const ANSWERS: Array<{ id: number; answer: string }> = fixture("judged-answers.json");
const QUESTION = { id: "q", question: "Which?", options: [{ label: "A", text: "a" }, { label: "B", text: "b" }, { label: "C", text: "c" }] };
const pick = (p: number, model?: string): JevAnswer => ({ type: "choice", choice: "o1", probabilities: { o1: p, o2: 1 - p }, model });

describe("the thresholds per model", () => {
  it("a pick at 0.82 is taken from d1-3b and the Haiku fallback, not from d1-2b, an unknown or an unnamed model", () => {
    const taken = ["d1-3b", "claude-haiku-5-5", "d1-2b", "d9-9b", undefined].map((model) => jevDecisions([pick(0.82, model)], [QUESTION])[0] !== undefined);

    expect(taken).toEqual([true, true, false, false, false]);
  });

  it("a paragraph check at 0.6 opens a done answer of d1-3b, not of d1-2b or an unknown model", () => {
    const states = ["d1-3b", "d1-2b", "d9-9b"].map((model) => readVerdict([{ type: "choice", choice: "done", probabilities: { done: 0.9 }, model }, { type: "choice", choice: "p1", probabilities: { p1: 1 }, model }], ["Report."], 0.6, "Report.").state);

    expect(states).toEqual(["open_decision", "done", "done"]);
  });

  it("knows only the models with an entry", () => {
    expect(["d1-2b", "d1-3b", "claude-haiku-5-5", "d9-9b", undefined].map((m) => thresholdsOf(m).known)).toEqual([true, true, true, false, false]);
  });
});

describe("the recorded answers of d1-2b", () => {
  it("at least 90% of the verdicts are right", () => {
    const right = RECORDED.judged.filter((j) => {
      const answer = ANSWERS.find((a) => a.id === j.id)?.answer ?? "";

      return readVerdict(j.answers, judgeParagraphs(answer), j.noul, answer).state === j.state;
    });

    expect(RECORDED.judged).toHaveLength(64);
    expect(right.length / RECORDED.judged.length).toBeGreaterThanOrEqual(0.9);
  });

  it("decides most questions the context answers, none of them wrongly, and at most one of the 36 matters of taste", () => {
    const { decideTop } = thresholdsOf(RECORDED.model);
    const taken = RECORDED.decisions.filter((d) => d.p >= decideTop);

    expect(taken.filter((d) => d.best > 0 && d.choice === d.best).length).toBeGreaterThanOrEqual(32);
    expect(taken.filter((d) => d.best > 0 && d.choice !== d.best)).toHaveLength(0);
    expect(taken.filter((d) => d.best === 0).length).toBeLessThanOrEqual(1);
  });
});
