import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type { Json } from "../shared/basics.ts";
import type { HaikuOutput, RunHaiku } from "./deps.ts";
import { askHaiku, haikuSchema } from "./haiku.ts";
import type { Question } from "./types.ts";

const NOUL: Question = { type: "noul", instructions: "Is this text a greeting?" };
const CHOICE: Question = { type: "choice", instructions: "What is this text?", criteria: { greeting: "says hello", question: "asks something" } };
const SCORE: Question = { type: "score", instructions: "Rate the sentiment", criteria: ["negative", "neutral", "positive"] };

type Call = { prompt: string; schema: unknown; timeoutMs: number; signal: AbortSignal };

const answered = (answers: Record<string, Record<string, Json>>): HaikuOutput => ({ answers });

async function ask(reply: HaikuOutput | Error, questions: Array<Question> = [NOUL], timeoutMs = 20_000, signal: AbortSignal = new AbortController().signal) {
  const calls: Array<Call> = [];

  const runHaiku: RunHaiku = async (prompt, schema, ms, sig) => {
    calls.push({ prompt, schema, timeoutMs: ms, signal: sig });

    if (reply instanceof Error) {
      throw reply;
    }

    return reply;
  };

  const res = await askHaiku(runHaiku, "Hello there!", questions, timeoutMs, signal);

  return { res, calls };
}

const first = async (reply: HaikuOutput, questions: Array<Question> = [NOUL]) => {
  const { res } = await ask(reply, questions);

  const list: Array<Record<string, Json>> = JSON.parse(typeof res.result === "string" ? res.result : "[]");

  return list[0];
};

afterEach(() => {
  vi.unstubAllEnvs();
});

const ok = (questions: Array<Question>, value: unknown) => haikuSchema(questions).safeParse(value).success;

describe("haikuSchema", () => {
  it("asks a noul for its type and a probability from 0 to 1", () => {
    expect(ok([NOUL], { answers: { q0: { type: "noul", noul: 0.5 } } })).toBe(true);
    expect(ok([NOUL], { answers: { q0: { type: "noul", noul: 1.5 } } })).toBe(false);
    expect(ok([NOUL], { answers: { q0: { type: "choice", noul: 0.5 } } })).toBe(false);
  });

  it("asks a choice for one of its options, a confidence and every option's probability", () => {
    const answer = { type: "choice", choice: "greeting", confidence: 0.9, probabilities: { greeting: 0.9, question: 0.1 } };

    expect(ok([CHOICE], { answers: { q0: answer } })).toBe(true);
    expect(ok([CHOICE], { answers: { q0: { ...answer, choice: "other" } } })).toBe(false);
    expect(ok([CHOICE], { answers: { q0: { ...answer, probabilities: { greeting: 0.9 } } } })).toBe(false);
    expect(ok([CHOICE], { answers: { q0: { ...answer, probabilities: { greeting: 0.9, question: 0.1, extra: 0 } } } })).toBe(false);
    expect(ok([CHOICE], { answers: { q0: { ...answer, confidence: 2 } } })).toBe(false);
  });

  it("asks a score for a level from 0 to levels-1, a confidence and every level's probability", () => {
    const answer = { type: "score", score: 1.5, confidence: 0.5, probabilities: { 0: 0.1, 1: 0.5, 2: 0.4 } };

    expect(ok([SCORE], { answers: { q0: answer } })).toBe(true);
    expect(ok([SCORE], { answers: { q0: { ...answer, score: 3 } } })).toBe(false);
    expect(ok([SCORE], { answers: { q0: { ...answer, score: -0.1 } } })).toBe(false);
    expect(ok([SCORE], { answers: { q0: { ...answer, probabilities: { 0: 0.1, 1: 0.5 } } } })).toBe(false);
  });

  it("keys several questions q0, q1, q2, all required, and rejects an extra key", () => {
    const answers = {
      q0: { type: "noul", noul: 0.5 },
      q1: { type: "choice", choice: "greeting", confidence: 1, probabilities: { greeting: 1, question: 0 } },
      q2: { type: "score", score: 1, confidence: 1, probabilities: { 0: 0, 1: 1, 2: 0 } },
    };

    expect(ok([NOUL, CHOICE, SCORE], { answers })).toBe(true);
    expect(ok([NOUL, CHOICE, SCORE], { answers: { q0: answers.q0, q1: answers.q1 } })).toBe(false);
    expect(ok([NOUL, CHOICE, SCORE], { answers: { ...answers, q3: answers.q0 } })).toBe(false);
    expect(ok([NOUL], { answers: { q0: answers.q0 }, extra: 1 })).toBe(false);
  });
});

const untilAborted: RunHaiku = (_prompt, _schema, _ms, signal) =>
  new Promise((_, reject) => {
    signal.addEventListener("abort", () => {
      reject(new Error("aborted"));
    });
  });

describe("askHaiku", () => {
  it("hands the generator the prompt, the call's schema, the timeout and a signal", async () => {
    const { calls } = await ask(answered({ q0: { type: "noul", noul: 0.5 } }));

    expect(calls).toHaveLength(1);
    expect(calls[0]?.prompt).toBe(`Text:\nHello there!\n\nQuestions (JSON):\n${JSON.stringify({ q0: NOUL })}`);
    expect(calls[0]?.timeoutMs).toBe(20_000);
    expect(calls[0]?.signal.aborted).toBe(false);
    expect(calls[0]?.schema).toBeInstanceOf(z.ZodObject);
  });

  it("reads the structured answers", async () => {
    expect((await ask(answered({ q0: { type: "noul", noul: 0.5 } }))).res).toEqual({ result: JSON.stringify([{ type: "noul", noul: 0.5, model: "claude-haiku-5-5" }]) });
  });

  it("a generator error is a fallback error with its message", async () => {
    expect((await ask(new Error("rate limited"))).res).toEqual({ deny: "request: fallback: rate limited" });
  });

  it("cuts a long generator error after 1000 characters", async () => {
    expect((await ask(new Error("x".repeat(5000)))).res).toEqual({ deny: `request: fallback: ${"x".repeat(1000)}` });

    expect((await ask(new Error("y".repeat(1000)))).res).toEqual({ deny: `request: fallback: ${"y".repeat(1000)}` });
  });

  it("an abandoned call answers the unprefixed abandon text, also when the generator failed", async () => {
    const controller = new AbortController();

    controller.abort();

    expect((await ask(new Error("aborted"), [NOUL], 20_000, controller.signal)).res).toEqual({ deny: "request: the call was abandoned" });

    expect((await ask(answered({ q0: { type: "noul", noul: 0.5 } }), [NOUL], 20_000, controller.signal)).res).toEqual({ deny: "request: the call was abandoned" });
  });

  it("a deadline is a fallback error", async () => {
    expect(await askHaiku(untilAborted, "Hello", [NOUL], 5, new AbortController().signal)).toEqual({ deny: "request: fallback: timeout after 5ms" });
  });

  it("a reply that does not fit the question is an error, never a made-up answer", async () => {
    expect((await ask(answered({ q0: { type: "noul", noul: 1.5 } }))).res).toEqual({ deny: "request: fallback: Haiku's reply had no valid noul answer for questions[0]" });

    expect((await ask(answered({ q0: { type: "choice", choice: "other", confidence: 1, probabilities: { greeting: 1, question: 0 } } }), [CHOICE])).res).toEqual({ deny: "request: fallback: Haiku's reply had no valid choice answer for questions[0]" });

    expect((await ask(answered({ q0: { type: "score", score: 1, confidence: 1, probabilities: { 0: 0, 1: 0, 2: 0 } } }), [SCORE])).res).toEqual({ deny: "request: fallback: Haiku's reply had no valid score answer for questions[0]" });

    expect((await ask(answered({}))).res).toEqual({ deny: "request: fallback: Haiku's reply had no valid noul answer for questions[0]" });
  });

  it("stretches noul away from 0.5, normalizes choice probabilities and derives the score as the mean level", async () => {
    expect((await first(answered({ q0: { type: "noul", noul: 0.5 } })))?.["noul"]).toBe(0.5);

    expect((await first(answered({ q0: { type: "noul", noul: 0.1 } })))?.["noul"]).toBe(0.0041);

    expect(Number((await first(answered({ q0: { type: "noul", noul: 0.8 } })))?.["noul"]) > 0.95).toBe(true);

    expect(await first(answered({ q0: { type: "choice", choice: "greeting", confidence: 0.8, probabilities: { greeting: 0.6, question: 0.6 } } }), [CHOICE])).toEqual({ type: "choice", choice: "greeting", confidence: 0.8, probabilities: { greeting: 0.5, question: 0.5 }, model: "claude-haiku-5-5" });

    expect(await first(answered({ q0: { type: "score", score: 4, confidence: 0.5, probabilities: { 0: 0.5, 1: 0.5, 2: 1 } } }), [SCORE])).toEqual({ type: "score", score: 1.25, confidence: 0.5, legend: { 0: "negative", 1: "neutral", 2: "positive" }, probabilities: { 0: 0.25, 1: 0.25, 2: 0.5 }, model: "claude-haiku-5-5" });
  });

  it("refuses to start inside a jev-api Haiku child", async () => {
    vi.stubEnv("JEV_API_HAIKU_CHILD", "1");

    const { res, calls } = await ask(answered({ q0: { type: "noul", noul: 0.5 } }));

    expect(res).toEqual({ deny: "request: fallback: refusing to start Haiku inside a jev-api Haiku child" });
    expect(calls).toHaveLength(0);
  });
});
