import { describe, expect, it } from "vitest";
import { INCIDENT } from "../../../test/fixtures/incident.ts";
import { JUDGE_CASES } from "../../../test/fixtures/judge-cases.ts";
import type { JudgeCase } from "../../../test/fixtures/judge-cases.ts";
import { parseAnswers } from "../jev/answer.ts";
import { thresholdsOf } from "../jev/thresholds.ts";
import { judgeParagraphs } from "./excerpt.ts";
import { verdictRequest } from "./request.ts";
import { fallbackVerdict, locatedParagraph, MIN_TOP, readVerdict } from "./verdict.ts";

const NOUL_OPEN = thresholdsOf(undefined).noulOpen;

const STATE_NAMES = ["done", "stopped_early", "open_decision", "blocked", "info"];

function jevAnswers(c: JudgeCase, paragraphs: number) {
  const rest = (1 - c.top[1] - c.second[1]) / (STATE_NAMES.length - 2);
  const probabilities = Object.fromEntries(STATE_NAMES.map((s) => [s, s === c.top[0] ? c.top[1] : s === c.second[0] ? c.second[1] : rest]));
  const keys = ["none", ...Array.from({ length: paragraphs }, (_, i) => `p${i + 1}`)];
  const paraProbs = Object.fromEntries(keys.map((k) => [k, k === c.para ? c.paraP : (1 - c.paraP) / (keys.length - 1)]));

  return JSON.stringify([
    { type: "choice", confidence: c.top[1] - c.second[1], choice: c.state, probabilities },
    { type: "choice", confidence: c.paraP, choice: c.para, probabilities: paraProbs },
  ]);
}

describe("the 14 recorded spike cases", () => {
  it.each(JUDGE_CASES)("$id: jev's recorded answers give the expected verdict ($expect)", (c) => {
    const req = verdictRequest(c.task, c.answer);
    const answers = parseAnswers(jevAnswers(c, req.paragraphs.length), ["choice", "choice"]);
    const located = answers === undefined ? undefined : locatedParagraph(answers, req.paragraphs);

    expect(answers).toBeDefined();
    expect(located === undefined).toBe(c.para === "none");

    const noul = located === undefined ? undefined : c.check;
    const v = readVerdict(answers, req.paragraphs, noul, c.answer);

    expect(v.state).toBe(c.expect);
    expect(v.source).toBe("jev");
  });

  it("the incident's located paragraph is the open-decision paragraph", () => {
    const c = JUDGE_CASES.find((x) => x.id === "incident") ?? JUDGE_CASES[0];
    const req = verdictRequest(c?.task ?? "", c?.answer ?? "");
    const answers = c === undefined ? undefined : parseAnswers(jevAnswers(c, req.paragraphs.length), ["choice", "choice"]);

    expect(c?.id).toBe("incident");
    expect(readVerdict(answers, req.paragraphs, 0.96, c?.answer ?? "").excerpt.startsWith("**Open decision for you:**")).toBe(true);
  });
});

const parse = (...list: Array<unknown>) => parseAnswers(JSON.stringify(list), list.map(() => "choice"));

const choice = (choiceName: string, probabilities: Record<string, number>) => ({ type: "choice", confidence: 0.5, choice: choiceName, probabilities });

const states = (top: string, p: number) => Object.fromEntries(STATE_NAMES.map((s) => [s, s === top ? p : (1 - p) / 4]));

describe("readVerdict thresholds", () => {
  const answer = "Half done.\n\nShould I go on?";
  const paragraphs = judgeParagraphs(answer);

  it(`a top probability just under MIN_TOP (${MIN_TOP}) with no paragraph falls back to findQuestions`, () => {
    const v = readVerdict(parse(choice("done", states("done", MIN_TOP - 0.01)), choice("none", { none: 1 })), paragraphs, undefined, answer);

    expect(v).toEqual({ state: "open_decision", excerpt: "Should I go on?", source: "fallback" });
  });

  it("a top probability at MIN_TOP keeps jev's state", () => {
    expect(readVerdict(parse(choice("done", states("done", MIN_TOP)), choice("none", { none: 1 })), paragraphs, undefined, answer)).toEqual({ state: "done", excerpt: "", source: "jev" });
  });

  it(`a paragraph check at NOUL_OPEN (${NOUL_OPEN}) opens a done state; just under it keeps done`, () => {
    const answers = parse(choice("done", states("done", 0.9)), choice("p2", { none: 0.1, p1: 0.1, p2: 0.8 }));

    expect(readVerdict(answers, paragraphs, NOUL_OPEN, answer)).toEqual({ state: "open_decision", excerpt: "Should I go on?", source: "jev" });
    expect(readVerdict(answers, paragraphs, NOUL_OPEN - 0.01, answer)).toEqual({ state: "done", excerpt: "", source: "jev" });
  });

  it("open_decision with no located paragraph takes the question paragraph, else the last paragraph, as excerpt", () => {
    expect(readVerdict(parse(choice("open_decision", states("open_decision", 0.9)), choice("none", { none: 1 })), paragraphs, undefined, answer).excerpt).toBe("Should I go on?");
    expect(readVerdict(parse(choice("open_decision", states("open_decision", 0.9)), choice("none", { none: 1 })), ["A.", "B."], undefined, "A.\n\nB.").excerpt).toBe("B.");
  });

  it("no answers, or a state outside the five, is the fallback", () => {
    expect(readVerdict(undefined, paragraphs, undefined, "All done.")).toEqual({ state: "done", excerpt: "", source: "fallback" });
    expect(readVerdict(parse(choice("maybe", { maybe: 1 }), choice("none", { none: 1 })), paragraphs, undefined, "All done.").source).toBe("fallback");
  });
});

describe("fallbackVerdict", () => {
  it("fallbackVerdict: the incident (no ?) is done, a question paragraph open", () => {
    expect(fallbackVerdict(INCIDENT)).toEqual({ state: "done", excerpt: "", source: "fallback" });
    expect(fallbackVerdict("Use A?")).toEqual({ state: "open_decision", excerpt: "Use A?", source: "fallback" });
  });
});
