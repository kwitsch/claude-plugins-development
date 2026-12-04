/**
 * The System One call: the answer handling of one request (`ask`) and the overflow reactions of one call (`answerJev`).
 * The request itself is the shared HTTP core's `sendRequest`, sent through the transport of `transport.ts`.
 *
 * @packageDocumentation
 */

import { askHaiku, HAIKU_MAX_CHARS, hasAnswerShape } from "./haiku.js";
import { cutState, DEFAULT_CONTEXT_TOKENS, DEFAULT_DENSITY, estimateTokens, isTooBig, learn, MAX_DENSITY, OPTIMISTIC_FACTOR, preflightError, refusedDensity, stateForBudget, timeBudgetTokens, tooBigError } from "./size.js";
import type { Knowledge, TooBig } from "./size.js";
import { now, sendOutcome } from "./transport.js";
import type { Link } from "./transport.js";
import { TOOL } from "./types.js";
import type { Engine, Env, Overflow, Question, ToolResult } from "./types.js";
import { fail, isRecord, json, questionId, questionsBody } from "./util.js";

/** A request that System One answered with an HTTP error status (4xx or 5xx) that is not a context refusal: Haiku takes the call over. */
type Failed = {
  /** What the tool reports when Haiku cannot answer either: `HTTP <status>` and the API's reason. */
  failed: string;
};

/**
 * Whether an answer is an HTTP failure for Haiku to take over.
 *
 * @param answer - What {@link ask} returned.
 * @returns True for {@link Failed}.
 */
function isFailed(answer: ToolResult | TooBig | Failed): answer is Failed {
  return "failed" in answer;
}

/**
 * Sends the questions of one tool call in one System One request and maps every outcome to a tool result.
 *
 * @param $ - The engine.
 * @param state - The text the questions are about.
 * @param questions - The questions, in input order.
 * @param env - The env values, trimmed, undefined when unset or blank.
 * @param timeoutMs - How long the request may take before the tool reports a timeout.
 * @param signal - Aborts when the call is abandoned; the hook then answers at once.
 * @param questionsChars - The characters of the questions as the request body carries them (`JSON.stringify` of {@link questionsBody}): with the state they are the prompt.
 * @param onSample - Told the characters of the prompt and the tokens the server counted for it (an answer's
 * `usage.input_tokens`, or a context refusal's `n_prompt_tokens`), whatever the outcome of the call.
 * @param link - The transport state: the request goes through the plugin's MCP server while it is available.
 * @returns The answers as a JSON array in question order, an error answer prefixed with the tool name, the server's
 * refusal of a prompt over its context window ({@link TooBig}), or an HTTP error status ({@link Failed}).
 */
export async function ask($: Engine, state: string, questions: Array<Question>, env: Env, timeoutMs: number, signal: AbortSignal, questionsChars: number, onSample: (chars: number, tokens: unknown) => void, link: Link): Promise<ToolResult | TooBig | Failed> {
  // The id of each question in the request and of its answer in the response.
  const ids = questions.map((_, i) => questionId(i));
  const questionsObject = questionsBody(questions);
  // The prompt the server tokenizes is the state plus the questions: both count for the density and the limit.
  const chars = state.length + questionsChars;

  const outcome = await sendOutcome($, link, env, state, questionsObject, timeoutMs, signal);

  if (outcome.kind === "error") {
    return fail(outcome.message);
  }

  if (outcome.kind === "http") {
    if (outcome.refusal) {
      // The refusal counts the prompt exactly: it teaches the density, and the caller reacts with the numbers.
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
  const list: Array<Record<string, unknown>> = [];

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
 * @param $ - The engine.
 * @param input - The validated state and questions.
 * @param mode - What to do with a prompt that does not fit: refuse with the numbers, cut the state (one retry after a refusal), or ask Haiku.
 * @param env - The env values, trimmed.
 * @param timeoutMs - The request timeout.
 * @param signal - Aborts when the call is abandoned.
 * @param know - What the module learned about the size limits; updated.
 * @param link - The transport state, passed on to every request.
 * @returns The tool result.
 */
export async function answerJev($: Engine, input: { state: string; questions: Array<Question> }, mode: Overflow, env: Env, timeoutMs: number, signal: AbortSignal, know: Knowledge, link: Link): Promise<ToolResult> {
  const questionsChars = JSON.stringify(questionsBody(input.questions)).length;

  const started = await now($);

  /** Haiku takes a call over whose request failed with an HTTP error: its timeout is the call's, less the time the request used. */
  const takeOver = async (why: string): Promise<ToolResult> => {
    const left = timeoutMs - ((await now($)) - started);

    if (signal.aborted) {
      return fail("the call was abandoned");
    }

    if (left < 1) {
      return fail(`${why}; no time left for the Haiku fallback`);
    }

    const r = await askHaiku($, cutState(input.state, HAIKU_MAX_CHARS), input.questions, Math.round(left), signal);

    // Haiku failed too: the model reads both reasons, the HTTP one first
    return r.deny?.startsWith(`${TOOL}: fallback: `) ? fail(`${why}; ${r.deny.slice(`${TOOL}: `.length)}`) : r;
  };

  // A refusal also tells the server's context window: remembered while the endpoint and model stay the same.
  const src = JSON.stringify([env.jevUrl, env.base, env.model]);

  if (know.nctxFor !== src) {
    know.nctx = DEFAULT_CONTEXT_TOKENS;
  }

  const send = async (state: string, requestMs: number = timeoutMs) => {
    const answer = await ask($, state, input.questions, env, requestMs, signal, questionsChars, (chars, tokens) => learn($, know, chars, tokens), link);

    if (isTooBig(answer)) {
      know.nctx = answer.tooBig.limit + 1;
      know.nctxFor = src;
    }

    return answer;
  };

  const limit = know.nctx - 1;
  const budget = Math.min(limit, timeBudgetTokens(timeoutMs));
  // Only what does not fit even at an optimistic density is refused before sending: a wrong refusal costs a valid call, a late one a fast 400.
  // The learned density is a mix over earlier states (hex, emoji), so it never makes this test stricter than the default's; it only sizes cuts.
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
    // after a refusal the request used part of the budget: Haiku gets the time left, as in takeOver; the preflight path sent nothing
    const left = refused ? timeoutMs - ((await now($)) - started) : timeoutMs;

    if (signal.aborted) {
      return fail("the call was abandoned");
    }

    if (left < 1) {
      return refused ? tooBigError(refused, budget) : preflightError(estimate, budget, limit, timeoutMs, stateForBudget(budget, know.density, questionsChars));
    }

    return await askHaiku($, cutState(input.state, HAIKU_MAX_CHARS), input.questions, Math.round(left), signal);
  }

  // truncate: what the budget (the limit and the timeout) allows, at the learned density, or after a refusal at the exact density its count gave;
  // a cut sent without a refusal before it (the preflight said no) that is refused too gets one more cut at its exact density, so never more than two requests
  // No state left to send (the questions alone fill the budget): the answer would be about an empty text, so refuse instead.
  // a cut that follows a request gets the time left, as in takeOver, and is sized to it; the first cut of the preflight path has the whole timeout
  const cut = async (r: TooBig["tooBig"] | undefined, afterRequest: boolean) => {
    const left = afterRequest ? timeoutMs - ((await now($)) - started) : timeoutMs;

    if (left < 1) {
      return r ? tooBigError(r, budget) : preflightError(estimate, budget, limit, timeoutMs, stateForBudget(budget, know.density, questionsChars));
    }

    const cutBudget = Math.min(limit, timeBudgetTokens(left));
    const keep = stateForBudget(r ? Math.min(cutBudget, r.limit) : cutBudget, r ? refusedDensity(r) : know.density, questionsChars);

    if (keep <= 0 && input.state.length > 0) {
      return r ? tooBigError(r, budget) : preflightError(estimate, budget, limit, timeoutMs, keep);
    }

    return send(cutState(input.state, keep), Math.round(left));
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
