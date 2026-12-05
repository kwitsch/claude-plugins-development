import { messageOf, named } from "../shared/basics.js";
import type { Json } from "../shared/basics.js";
import { sendRequest } from "../shared/http.js";
import type { DoFetch, HttpEnv } from "../shared/http.js";
import { isRecord } from "./guards.js";
import { askHaiku, hasAnswerShape } from "./haiku.js";
import { HAIKU_MAX_CHARS } from "./options.js";
import type { Overflow } from "./options.js";
import { questionId, questionsBody } from "./questions.js";
import { cutState, estimateTokens, OPTIMISTIC_FACTOR, stateForBudget } from "./size/cut.js";
import { learn } from "./size/knowledge.js";
import type { Knowledge } from "./size/knowledge.js";
import { timeBudgetTokens } from "./size/latency.js";
import { DEFAULT_CONTEXT_TOKENS, DEFAULT_DENSITY, MAX_DENSITY } from "./size/limits.js";
import { isTooBig, preflightError, refusedDensity, tooBigError } from "./size/refusal.js";
import type { TooBig } from "./size/refusal.js";
import { TOOL } from "./types.js";
import type { Deps, Question, SignalFetch, ToolResult } from "./types.js";
import { fail, json } from "./util.js";

const NETWORK_CODE = /^[A-Z0-9_]{1,64}$/;

/** A request that System One answered with an HTTP error status (4xx or 5xx) that is not a context refusal: Haiku takes the call over. */
type Failed = {
  /** What the tool reports when Haiku cannot answer either: `HTTP <status>` and the API's reason. */
  failed: string;
};

function isFailed(answer: ToolResult | TooBig | Failed): answer is Failed {
  return "failed" in answer;
}

/**
 * Binds the deadline and the call's signal to one request: the returned DoFetch passes
 * `AbortSignal.any([AbortSignal.timeout(timeoutMs), signal])` into every `fetch` call, so the deadline and a cancel
 * close the connection (also mid-body), and names which one ended it.
 *
 * @param fetch - The real HTTP call (realFetch) or a test double.
 * @param timeoutMs - The request's deadline; its timer starts now.
 * @param signal - Aborts when the call is abandoned.
 * @returns The DoFetch that `sendRequest` takes; it throws an `AbortError` (abandoned, checked first), a `TimeoutError`, or the network error with its cause code appended.
 */
export function deadlineFetch(fetch: SignalFetch, timeoutMs: number, signal: AbortSignal) {
  const timeout = AbortSignal.timeout(timeoutMs);
  const both = AbortSignal.any([timeout, signal]);

  const doFetch: DoFetch = async (url, init) => {
    try {
      return await fetch(url, init, both);
    } catch (error) {
      if (signal.aborted) {
        throw named("AbortError", "the call was abandoned");
      }

      if (timeout.aborted) {
        throw named("TimeoutError", `timeout after ${timeoutMs}ms`);
      }

      const cause: unknown = error instanceof Error ? error.cause : undefined;
      const code = typeof cause === "object" && cause !== null ? (cause as { code?: unknown }).code : undefined;

      throw typeof code === "string" && NETWORK_CODE.test(code) ? new Error(`${messageOf(error)} (${code})`) : error;
    }
  };

  return doFetch;
}

/**
 * Sends the questions of one call in one System One request and maps every outcome to a tool result.
 *
 * @param deps - The injected I/O.
 * @param state - The text the questions are about.
 * @param questions - The questions, in input order.
 * @param env - The env values, trimmed, undefined when unset or blank.
 * @param timeoutMs - How long the request may take before the tool reports a timeout.
 * @param signal - Aborts when the call is abandoned.
 * @param questionsChars - The characters of the questions as the request body carries them (`JSON.stringify` of {@link questionsBody}): with the state they are the prompt.
 * @param onSample - Told the characters of the prompt and the tokens the server counted for it (an answer's
 * `usage.input_tokens`, or a context refusal's `n_prompt_tokens`), whatever the outcome of the call.
 * @returns The answers as a JSON array in question order, an error answer prefixed with the tool name, the server's
 * refusal of a prompt over its context window ({@link TooBig}), or an HTTP error status ({@link Failed}).
 */
// oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
export async function ask(deps: Deps, state: string, questions: Array<Question>, env: HttpEnv, timeoutMs: number, signal: AbortSignal, questionsChars: number, onSample: (chars: number, tokens: unknown) => void): Promise<ToolResult | TooBig | Failed> {
  const ids = questions.map((_, i) => questionId(i));
  const questionsObject = questionsBody(questions);
  const chars = state.length + questionsChars;

  const outcome = await sendRequest(env, state, questionsObject, deadlineFetch(deps.fetch, timeoutMs, signal));

  if (outcome.kind === "error") {
    return fail(outcome.message);
  }

  if (outcome.kind === "http") {
    if (outcome.refusal) {
      onSample(chars, outcome.refusal.tokens);

      return { tooBig: { tokens: outcome.refusal.tokens, limit: outcome.refusal.nctx - 1, chars, questionsChars } };
    }

    return { failed: `HTTP ${outcome.status}${outcome.reason === undefined ? "" : `: ${outcome.reason}`}` };
  }

  const body = json(outcome.text);

  if (body === undefined) {
    return fail(`HTTP ${outcome.status} response was not valid JSON`);
  }

  const usage = isRecord(body) ? body["usage"] : undefined;

  if (isRecord(usage)) {
    onSample(chars, usage["input_tokens"]);
  }

  const answers = isRecord(body) ? body["answers"] : undefined;
  const list: Array<Record<string, Json>> = [];

  for (const [i, q] of questions.entries()) {
    const answer = isRecord(answers) ? answers[ids[i]] : undefined;

    if (!isRecord(answer) || !hasAnswerShape(q, answer)) {
      return fail(`response had no valid ${q.type} answer for questions[${i}]`);
    }

    list.push(answer);
  }

  return { result: JSON.stringify(list) };
}

/**
 * Answers one call through System One, reacting to a prompt that cannot work: before sending (the optimistic estimate
 * does not fit the budget the limit and the timeout give) or after the server's refusal (its exact count).
 *
 * @param deps - The injected I/O (fetch, the Haiku child, the clock, the density file).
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

    const r = await askHaiku(deps.runClaude, cutState(input.state, HAIKU_MAX_CHARS), input.questions, Math.round(left), signal);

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

    return await askHaiku(deps.runClaude, cutState(input.state, HAIKU_MAX_CHARS), input.questions, Math.round(left), signal);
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

    const sent = await send(cutState(input.state, keep), Math.round(left));

    return sent;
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
