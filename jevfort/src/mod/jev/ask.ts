import { clip } from "../context/context.js";
import type { Io } from "../engine/io.js";
import { turn } from "../state/turn.js";
import { isAnswer, isRecord } from "./answers.js";
import { HAIKU_API_TIMEOUT_S, HAIKU_TIMEOUT_MS } from "./model-timeouts.js";
import { jevPause, pauseAfterTimeout } from "./pause.js";
import { resultText } from "./result.js";
import { JEV_API_TIMEOUT_S, TIMEOUT_MS } from "./timeouts.js";
import { MAX_ERROR } from "./tools.js";
import type { JevResult, Question } from "./types.js";

const API_TIMEOUT = /\btimeout after \d+ms\b/;

const clipped = (r: JevResult) => (r.ok ? r : { ok: false, error: clip(r.error, MAX_ERROR) } satisfies JevResult);

/**
 * A deadline on the engine's clock.
 *
 * @param io - The engine.
 * @param ms - The deadline.
 * @returns The promise that resolves undefined at the deadline and the cancel of its timer.
 */
export function deadline(io: Io, ms: number) {
  let timer: { cancel(): void } | undefined;

  const elapsed = new Promise<undefined>((resolve) => {
    timer = io.after(ms, () => resolve(undefined));
  });

  return { elapsed, cancel: () => timer?.cancel() };
}

async function requestAnswers(io: Io, state: unknown, entries: ReadonlyArray<[string, Question]>, apiTimeoutS: number) {
  const read = resultText(await io.request(JSON.stringify(state), entries.map(([, q]) => q), apiTimeoutS));

  if (!read.ok) {
    throw new Error(read.error);
  }

  let list: unknown;

  try {
    list = JSON.parse(read.text);
  } catch {
    throw new Error("request: result is not JSON");
  }

  if (!Array.isArray(list) || list.length !== entries.length) {
    throw new Error(`request: expected ${entries.length} answers`);
  }

  const first: unknown = list[0];
  const model = isRecord(first) && typeof first["model"] === "string" ? first["model"] : undefined;

  const answers = Object.fromEntries(entries.map(([id, q], i) => {
    const answer: unknown = list[i];

    if (!isAnswer(answer, q.type)) {
      throw new Error(`request: no valid ${q.type} answer for questions[${i}]`);
    }

    return [id, answer];
  }));

  return { answers, model };
}

/**
 * Asks Jev all questions of one decision in one request, all or nothing, within its budget; a timeout pauses later requests.
 *
 * @param io - The engine.
 * @param state - The state sent to Jev as JSON.
 * @param questions - The questions by id.
 * @returns The answers by id, or the failure; never a throw.
 */
export async function askJev(io: Io, state: unknown, questions: Record<string, Question>) {
  const startedAt = await io.now().catch(() => Date.now());

  if (startedAt < jevPause.at) {
    Object.assign(jevPause, { until: 0, ms: 0, at: 0, error: "" });
  }

  if (startedAt < jevPause.until) {
    return { ok: false, error: `paused for ${Math.ceil((jevPause.until - startedAt) / 1000)} s after a timeout (${jevPause.error})` } satisfies JevResult;
  }

  if (!turn.haikuPath && !turn.running) {
    turn.readBetween = true;
  }

  const haiku = await (turn.haikuPath ??= io.jevEnv().then((vals) => !vals.some((v) => v?.trim()), () => true));

  const budgetMs = haiku ? HAIKU_TIMEOUT_MS : TIMEOUT_MS;
  const call = requestAnswers(io, state, Object.entries(questions), haiku ? HAIKU_API_TIMEOUT_S : JEV_API_TIMEOUT_S);

  void Promise.allSettled([call]);

  const timer = deadline(io, budgetMs);

  try {
    const read = await Promise.race([call, timer.elapsed]);

    if (!read) {
      pauseAfterTimeout(startedAt, budgetMs, `timeout after ${budgetMs}ms`);

      return clipped({ ok: false, error: `timeout after ${budgetMs}ms` });
    }

    jevPause.ms = 0;
    jevPause.until = 0;

    return clipped({ ok: true, ...read });
  } catch (error_) {
    const error = error_ instanceof Error ? error_.message : String(error_);
    const timedOut = API_TIMEOUT.exec(error);

    if (timedOut) {
      pauseAfterTimeout(startedAt, budgetMs, timedOut[0]);
    }

    return clipped({ ok: false, error });
  } finally {
    timer.cancel();
  }
}
