import { describe, expect, it } from "vitest";
import { INCIDENT } from "../../claude-tests/incident.ts";
import { JUDGE_CASES } from "../../test/fixtures/judge-cases.ts";
import type { JudgeCase } from "../../test/fixtures/judge-cases.ts";
import { checkRequest, clipAnswer, fallbackVerdict, JEV_TIMEOUT_S, judgeParagraphs, locatedParagraph, MIN_TOP, NOUL_OPEN, OPEN_ALONE, parseAnswers, readVerdict, toolText, topOf, verdictRequest } from "./verdict.ts";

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

  it(`open_decision with no located paragraph: at OPEN_ALONE (${OPEN_ALONE}) open, just under it the fallback judges (the live false positive)`, () => {
    const done = "Chose A: requestTimeoutMs. DONE";

    expect(readVerdict(parse(choice("open_decision", states("open_decision", OPEN_ALONE)), choice("none", { none: 1 })), ["x"], undefined, done)).toEqual({ state: "open_decision", excerpt: done, source: "jev" });
    expect(readVerdict(parse(choice("open_decision", states("open_decision", OPEN_ALONE - 0.01)), choice("none", { none: 1 })), ["x"], undefined, done)).toEqual({ state: "done", excerpt: "", source: "fallback" });
  });

  it("no answers, or a state outside the five, is the fallback", () => {
    expect(readVerdict(undefined, paragraphs, undefined, "All done.")).toEqual({ state: "done", excerpt: "", source: "fallback" });
    expect(readVerdict(parse(choice("maybe", { maybe: 1 }), choice("none", { none: 1 })), paragraphs, undefined, "All done.").source).toBe("fallback");
  });
});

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

describe("the requests", () => {
  it("the verdict request asks two choice questions with the recipe's deadline and no truncation", () => {
    const { input, paragraphs } = verdictRequest("Do X.", "Done.\n\n```\nwhy?\n```\n\nPR open.");

    expect(paragraphs).toEqual(["Done.", "PR open."]);
    expect(input.timeout).toBe(JEV_TIMEOUT_S);
    expect(input.overflow).toBe("error");
    expect(input.questions.map((q) => q.type)).toEqual(["choice", "choice"]);
    expect(Object.keys(input.questions[1]?.criteria ?? {})).toEqual(["none", "p1", "p2"]);
    expect(input.state.startsWith("USER TASK:\nDo X.\n\nASSISTANT'S FINAL ANSWER")).toBe(true);
  });

  it("the task is cut to 1500 code points and an unknown task is named so", () => {
    expect(verdictRequest("x".repeat(2000), "a").input.state).toContain(`USER TASK:\n${"x".repeat(1500)}\n\n`);
    expect(verdictRequest("", "a").input.state).toContain("USER TASK:\n(unknown)\n\n");
  });

  it("over 40 paragraphs keeps the first 10 and the last 30, each option cut to 300 code points", () => {
    const answer = Array.from({ length: 50 }, (_, i) => `para ${i} ${"y".repeat(400)}`).join("\n\n");
    const { input, paragraphs } = verdictRequest("t", answer);

    expect(paragraphs.length).toBe(40);
    expect(paragraphs[10]?.startsWith("para 20 ")).toBe(true);
    expect([...(input.questions[1]?.criteria["p1"] ?? "")].length).toBe(300);
  });

  it("a paragraph over 800 code points keeps 480 head and 240 tail; a text over 6000 keeps head and tail around an omission line", () => {
    const p = `${"a".repeat(500)}${"b".repeat(400)}`;

    expect(clipAnswer(p)).toBe(`${"a".repeat(480)} [...] ${"b".repeat(240)}`);

    const long = Array.from({ length: 20 }, () => "c".repeat(700)).join("\n\n");
    const clipped = clipAnswer(long);

    expect([...clipped].length < 6100).toBe(true);
    expect(clipped).toContain("characters omitted");
  });

  it("the paragraph check asks one noul question on the paragraph alone", () => {
    const r = checkRequest("Which way to go:");

    expect(r.state).toBe("Which way to go:");
    expect(r.questions.map((q) => q.type)).toEqual(["noul"]);
  });
});

describe("helpers", () => {
  it("topOf gives the top probability and its margin", () => {
    const t = topOf({ probabilities: { a: 0.7, b: 0.2, c: 0.1 } });

    expect(t.top).toBe(0.7);
    expect(t.margin).toBeCloseTo(0.5);
  });

  it("fallbackVerdict: the incident (no ?) is done, a question paragraph open", () => {
    expect(fallbackVerdict(INCIDENT)).toEqual({ state: "done", excerpt: "", source: "fallback" });
    expect(fallbackVerdict("Use A?")).toEqual({ state: "open_decision", excerpt: "Use A?", source: "fallback" });
  });

  it.each([
    { name: "a deny", r: { deny: "no tool named x" }, want: { error: "no tool named x" } },
    { name: "an MCP text", r: { result: [{ type: "text", text: "[1]" }], text: "[1]" }, want: { text: "[1]" } },
    { name: "text parts only", r: { result: [{ type: "text", text: "[2]" }] }, want: { text: "[2]" } },
    { name: "a string result", r: { result: "[3]" }, want: { text: "[3]" } },
    { name: "an error", r: { result: "bad", isError: true }, want: { error: "bad" } },
    { name: "an empty result", r: { result: "" }, want: { error: "no result" } },
    { name: "no object", r: undefined, want: { error: "no result" } },
  ])("toolText: $name", ({ r, want }) => {
    expect(toolText(r)).toEqual(want);
  });
});
