import type { Experimental_DecisionQuestion } from "ai";
import { contextRefusal } from "../shared/answers.js";
import { isRecord, messageOf } from "../shared/basics.js";
import { askHaiku, hasAnswerShape } from "./haiku.js";
import { HAIKU_MAX_CHARS } from "./options.js";
import type { Overflow } from "./options.js";
import { apiErrorReason, apiErrorRedactor, endpoint } from "./provider.js";
import { questionId, questionsBody } from "./questions.js";
import { cutState, estimateTokens, OPTIMISTIC_FACTOR, stateForBudget } from "./size/cut.js";
import { learn } from "./size/knowledge.js";
import type { Knowledge } from "./size/knowledge.js";
import { timeBudgetTokens } from "./size/latency.js";
import { DEFAULT_CONTEXT_TOKENS, DEFAULT_DENSITY, MAX_DENSITY } from "./size/limits.js";
import { isTooBig, preflightError, refusedDensity, tooBigError } from "./size/refusal.js";
import type { TooBig } from "./size/refusal.js";
import { TOOL } from "./types.js";
import type { Deps, HttpEnv, Question, ToolResult } from "./types.js";
import { fail } from "./util.js";
import { createTypeSafeAi, experimental_decide } from "./vendor.js";

const NETWORK_CODE = /^[A-Z0-9_]{1,64}$/;
const DEFAULT_MODEL = "jev-latest";

/** A request that System One answered with an HTTP error status (4xx or 5xx) that is not a context refusal: Haiku takes the call over. */
type Failed = {
  /** What the tool reports when Haiku cannot answer either: `HTTP <status>` and the API's reason. */
  failed: string;
};

function isFailed(answer: ToolResult | TooBig | Failed): answer is Failed {
  return "failed" in answer;
}

function decisionQuestions(questions: Array<Question>) {
  const mapped: Record<string, Experimental_DecisionQuestion> = {};

  for (const [i, question] of questions.entries()) {
    let decision: Experimental_DecisionQuestion;

    if (question.type === "noul") {
      decision = question.criteria === undefined
        ? { type: "boolean", instructions: question.instructions }
        : { type: "boolean", instructions: question.instructions, criteria: question.criteria };
    } else {
      decision = question;
    }

    mapped[questionId(i)] = decision;
  }

  return mapped;
}

function isUnit(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1;
}

type Meta = { confidence: unknown; legend: unknown };

function fromDecision(question: Question, answer: unknown, meta: Meta) {
  if (!isRecord(answer)) {
    return undefined;
  }

  if (question.type === "noul") {
    return answer["type"] === "boolean" && isUnit(answer["probability"]) ? { type: "noul", noul: answer["probability"] } : undefined;
  }

  if (answer["type"] !== question.type || !isUnit(meta.confidence)) {
    return undefined;
  }

  const base = { type: question.type, confidence: meta.confidence };

  if (question.type === "choice") {
    const mapped = { ...base, choice: answer["choice"], probabilities: answer["probabilities"] };

    return hasAnswerShape(question, mapped) ? mapped : undefined;
  }

  const legend = isRecord(meta.legend) ? meta.legend : Object.fromEntries(question.criteria.map((level, i) => [i, level]));
  const mapped = { ...base, score: answer["score"], legend, probabilities: answer["probabilities"] };

  return hasAnswerShape(question, mapped) ? mapped : undefined;
}

function responseError(error: unknown) {
  if (!isRecord(error)) {
    return {};
  }

  return {
    status: typeof error["statusCode"] === "number" ? error["statusCode"] : undefined,
    body: typeof error["responseBody"] === "string" ? error["responseBody"] : undefined,
  };
}

function networkCode(error: unknown) {
  let current: unknown = error;

  for (let depth = 0; depth < 4 && isRecord(current); depth++) {
    const code = current["code"];

    if (typeof code === "string" && NETWORK_CODE.test(code)) {
      return code;
    }

    current = current["cause"];
  }

  return undefined;
}

function networkMessage(error: unknown) {
  const code = networkCode(error);

  if (isRecord(error) && error["name"] === "AI_APICallError") {
    return code ? `fetch failed (${code})` : "fetch failed";
  }

  const text = messageOf(error);

  return code && !text.includes(`(${code})`) ? `${text} (${code})` : text;
}

/**
 * Sends one decision request through the TypeSafe AI SDK and maps its typed answers to Jev's request output.
 *
 * @param deps - The injected I/O.
 * @param state - The text the questions are about.
 * @param questions - The questions, in input order.
 * @param env - The env values, trimmed, undefined when unset.
 * @param timeoutMs - How long the request may take before the tool reports a timeout.
 * @param signal - Aborts when the call is abandoned.
 * @param questionsChars - The characters of the questions as the request body carries them (`JSON.stringify` of {@link questionsBody}): with the state they are the prompt.
 * @param onSample - Told the characters of the prompt and the tokens the server counted for it (an answer's `usage.inputTokens`, or a context refusal's `n_prompt_tokens`), whatever the outcome of the call.
 * @returns The answers as a JSON array in question order, an error answer prefixed with the tool name, the server's refusal of a prompt over its context window ({@link TooBig}), or an HTTP error status ({@link Failed}).
 */
// oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
export async function ask(deps: Deps, state: string, questions: Array<Question>, env: HttpEnv, timeoutMs: number, signal: AbortSignal, questionsChars: number, onSample: (chars: number, tokens: unknown) => void): Promise<ToolResult | TooBig | Failed> {
  const target = endpoint(env.jevUrl, env.base);

  if (!target.ok) {
    return fail(target.error);
  }

  const timeout = AbortSignal.timeout(timeoutMs);
  const requestSignal = AbortSignal.any([timeout, signal]);

  const provider = createTypeSafeAi({
    apiKey: env.key ?? "",
    fetch: async (_input, init) => {
      const url = target.url;
      const headers = new Headers(init?.headers);

      if (!env.key || !/^https:/i.test(url)) {
        headers.delete("Authorization");
      }

      const response = await deps.fetch(url, {
        method: init?.method ?? "POST",
        headers: Object.fromEntries(headers.entries()),
        body: typeof init?.body === "string" ? init.body : "",
      }, init?.signal ?? requestSignal);

      return new Response([204, 205, 304].includes(response.status) ? null : response.text, { status: response.status, headers: { "content-type": "application/json" } });
    },
  });

  const ids = questions.map((_, i) => questionId(i));
  const chars = state.length + questionsChars;

  try {
    const result = await experimental_decide({
      model: provider.decisionModel(env.model ?? DEFAULT_MODEL),
      state,
      questions: decisionQuestions(questions),
      abortSignal: requestSignal,
      maxRetries: 0,
    });

    if (signal.aborted) {
      return fail("the call was abandoned");
    }

    if (timeout.aborted) {
      return fail(`timeout after ${timeoutMs}ms`);
    }

    onSample(chars, result.usage.inputTokens);

    const list: Array<NonNullable<ReturnType<typeof fromDecision>>> = [];
    const typesafe: unknown = result.providerMetadata?.["typesafe"];

    const metaOf = (field: "confidence" | "legend", id: string) => {
      const map = isRecord(typesafe) ? typesafe[field] : undefined;

      return isRecord(map) ? map[id] : undefined;
    };

    for (const [i, question] of questions.entries()) {
      const id = ids[i];
      const answer = fromDecision(question, isRecord(result.answers) ? result.answers[id] : undefined, { confidence: metaOf("confidence", id), legend: metaOf("legend", id) });

      if (answer === undefined) {
        return fail(`response had no valid ${question.type} answer for questions[${i}]`);
      }

      list.push(answer);
    }

    return { result: JSON.stringify(list) };
  } catch (error) {
    if (signal.aborted) {
      return fail("the call was abandoned");
    }

    if (timeout.aborted) {
      return fail(`timeout after ${timeoutMs}ms`);
    }

    if (isRecord(error) && error["name"] === "AI_InvalidResponseDataError") {
      return fail("response had no valid answer for the questions");
    }

    const { status, body } = responseError(error);

    if (status !== undefined && status < 400) {
      return fail(`HTTP ${status} response was not valid JSON`);
    }

    if (status !== undefined) {
      const refusal = body === undefined || status !== 400 ? undefined : contextRefusal(body);

      if (refusal) {
        onSample(chars, refusal.tokens);

        return { tooBig: { tokens: refusal.tokens, limit: refusal.nctx - 1, chars, questionsChars } };
      }

      const reason = body === undefined ? undefined : apiErrorReason(env, target.url, body);

      return { failed: `HTTP ${status}${reason === undefined ? "" : `: ${reason}`}` };
    }

    return fail(apiErrorRedactor(env, target.url).redact(networkMessage(error)));
  }
}

/**
 * Answers one call through System One, reacting to a prompt that cannot work: before sending (the optimistic estimate
 * does not fit the budget the limit and the timeout give) or after the server's refusal (its exact count).
 *
 * @param deps - The injected I/O (TypeSafe AI transport, Haiku generator, clock and density file).
 * @param input - The validated state and questions.
 * @param mode - What to do with a prompt that does not fit: refuse with the numbers, cut the state (one retry after a refusal), or ask Haiku.
 * @param env - The env values, trimmed.
 * @param timeoutMs - The request timeout: the call's one deadline.
 * @param signal - Aborts when the call is abandoned.
 * @param know - What the process learned about the size limits; updated.
 * @returns The tool result.
 */
export async function answerJev(deps: Deps, input: { state: string; questions: Array<Question> }, mode: Overflow, env: HttpEnv, timeoutMs: number, signal: AbortSignal, know: Knowledge) {
  const questionsChars = JSON.stringify(questionsBody(input.questions)).length;

  const started = deps.now();

  const takeOver = async (why: string) => {
    const left = timeoutMs - (deps.now() - started);

    if (signal.aborted) {
      return fail("the call was abandoned");
    }

    if (left < 1) {
      return fail(`${why}; no time left for the Haiku fallback`);
    }

    const r = await askHaiku(deps.runHaiku, cutState(input.state, HAIKU_MAX_CHARS), input.questions, Math.round(left), signal);

    return r.deny?.startsWith(`${TOOL}: fallback: `) ? fail(`${why}; ${r.deny.slice(`${TOOL}: `.length)}`) : r;
  };

  const src = JSON.stringify([env.jevUrl, env.base, env.model]);

  if (know.nctxFor !== src) {
    know.nctx = DEFAULT_CONTEXT_TOKENS;
  }

  const send = async (state: string, requestMs: number = timeoutMs) => {
    const answer = await ask(deps, state, input.questions, env, requestMs, signal, questionsChars, (chars, tokens) => learn(know, chars, tokens, deps.densityFile));

    if (isTooBig(answer)) {
      know.nctx = answer.tooBig.limit + 1;
      know.nctxFor = src;
    }

    return answer;
  };

  const limit = know.nctx - 1;
  const budget = Math.min(limit, timeBudgetTokens(timeoutMs));
  const estimate = estimateTokens(input.state.length + questionsChars, Math.min(MAX_DENSITY, OPTIMISTIC_FACTOR * Math.max(DEFAULT_DENSITY, know.density)));
  let refused: TooBig["tooBig"] | undefined;

  if (estimate <= budget) {
    const first = await send(input.state);

    if (isFailed(first)) {
      return await takeOver(first.failed);
    }

    if (!isTooBig(first)) {
      return first;
    }

    refused = first.tooBig;

    if (signal.aborted) {
      return fail("the call was abandoned");
    }
  }

  if (mode === "error") {
    return refused ? tooBigError(refused, budget) : preflightError(estimate, budget, limit, timeoutMs, stateForBudget(budget, know.density, questionsChars));
  }

  if (mode === "haiku") {
    const left = refused ? timeoutMs - (deps.now() - started) : timeoutMs;

    if (signal.aborted) {
      return fail("the call was abandoned");
    }

    if (left < 1) {
      return refused ? tooBigError(refused, budget) : preflightError(estimate, budget, limit, timeoutMs, stateForBudget(budget, know.density, questionsChars));
    }

    return await askHaiku(deps.runHaiku, cutState(input.state, HAIKU_MAX_CHARS), input.questions, Math.round(left), signal);
  }

  const cut = async (r: TooBig["tooBig"] | undefined, afterRequest: boolean) => {
    const left = afterRequest ? timeoutMs - (deps.now() - started) : timeoutMs;

    if (left < 1) {
      return r ? tooBigError(r, budget) : preflightError(estimate, budget, limit, timeoutMs, stateForBudget(budget, know.density, questionsChars));
    }

    const cutBudget = Math.min(limit, timeBudgetTokens(left));
    const keep = stateForBudget(r ? Math.min(cutBudget, r.limit) : cutBudget, r ? refusedDensity(r) : know.density, questionsChars);

    if (keep <= 0 && input.state.length > 0) {
      return r ? tooBigError(r, budget) : preflightError(estimate, budget, limit, timeoutMs, keep);
    }

    return await send(cutState(input.state, keep), Math.round(left));
  };

  let answer = await cut(refused, !!refused);

  if (!refused && isTooBig(answer)) {
    if (signal.aborted) {
      return fail("the call was abandoned");
    }

    answer = await cut(answer.tooBig, true);
  }

  if (isFailed(answer)) {
    return await takeOver(answer.failed);
  }

  return isTooBig(answer) ? tooBigError(answer.tooBig, budget) : answer;
}
