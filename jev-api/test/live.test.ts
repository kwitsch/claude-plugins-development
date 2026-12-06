import process from "node:process";
import { describe, expect, it } from "vitest";
import { answerRequest } from "../src/mcp/answer.ts";
import { generateClaude } from "../src/mcp/haiku.ts";
import { readConfig, realFetch } from "../src/mcp/serve.ts";
import { newKnowledge } from "../src/mcp/size/knowledge.ts";
import type { Deps } from "../src/mcp/types.ts";
import type { Json } from "../src/shared/basics.ts";

const QUESTIONS: Array<Json> = [
  { type: "noul", instructions: "Is this text a greeting?", criteria: { true: "a greeting", false: "anything else" } },
  { type: "choice", instructions: "What is this text?", criteria: { greeting: "says hello", question: "asks something" } },
  { type: "score", instructions: "Rate the sentiment", criteria: ["negative", "neutral", "positive"] },
];

const deps: Deps = { fetch: realFetch, runHaiku: generateClaude, now: () => Date.now(), densityFile: undefined };

function expectAnswers(result: unknown) {
  expect(typeof result).toBe("string");

  const list: Array<Record<string, Json>> = JSON.parse(String(result));
  const [noul, choice, score] = list;

  expect([noul?.["type"], choice?.["type"], score?.["type"]]).toEqual(["noul", "choice", "score"]);
  expect(Number(noul?.["noul"]) >= 0 && Number(noul?.["noul"]) <= 1).toBe(true);
  expect(["greeting", "question"]).toContain(choice?.["choice"]);
  expect(Number(score?.["score"]) >= 0 && Number(score?.["score"]) <= 2).toBe(true);
}

describe.skipIf(!process.env["JEV_URL"])("live JEV System One (JEV_URL)", () => {
  it("request answers a noul, a choice and a score question in one request", { timeout: 60_000 }, async () => {
    const noHaiku: Deps = {
      ...deps,
      runHaiku: () => {
        throw new Error("Haiku fallback was used: the Jev request failed");
      },
    };

    const r = await answerRequest({ state: "Hello there!", questions: QUESTIONS }, readConfig(process.env), newKnowledge(), noHaiku, new AbortController().signal);

    expect(r.deny).toBeUndefined();

    expectAnswers(r.result);
  });
});

describe.skipIf(process.env["JEV_API_LIVE_HAIKU"] !== "1")("live Haiku through the Claude Code AI SDK provider (JEV_API_LIVE_HAIKU=1)", () => {
  it("the provider answers a noul, a choice and a score question and the elapsed ms are logged", { timeout: 60_000 }, async () => {
    const started = Date.now();

    const r = await answerRequest({ state: "Hello there!", questions: QUESTIONS, timeout: 30 }, {}, newKnowledge(), deps, new AbortController().signal);

    process.stderr.write(`jev-api live Haiku: ${Date.now() - started} ms\n`);

    expect(r.deny).toBeUndefined();

    expectAnswers(r.result);
  });
});
