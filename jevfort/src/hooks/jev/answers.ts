import type { Answer, Question } from "./types.js";
import type { JsonValue as Json } from "claude-code";

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/**
 * Whether a value is a non-null object.
 *
 * @param v - The value to test.
 * @returns True for an object, so its members can be read as `unknown`.
 */
export const isRecord = (v: unknown): v is { [k: string]: Json } => typeof v === "object" && v !== null;

/**
 * Whether a request answer has the asked type and the fields jevfort reads from it.
 *
 * @param a - One entry of jev-api's answer array.
 * @param type - The asked question type.
 * @returns True when the answer can be used without further checks.
 */
export function isAnswer(a: unknown, type: Question["type"]): a is Answer {
  if (!isRecord(a) || a["type"] !== type) {
    return false;
  }

  if (type === "noul") {
    return finite(a["noul"]);
  }

  const p = a["probabilities"];

  if (!finite(a["confidence"]) || typeof p !== "object" || p === null || !Object.values(p).every(finite)) {
    return false;
  }

  return type === "choice" ? typeof a["choice"] === "string" : finite(a["score"]);
}

/**
 * The `noul` probability of answer `id`.
 *
 * @param answers - A request's answers.
 * @param id - The question id.
 * @returns The probability, or `undefined` when the answer is missing or of another type.
 */
export function noul(answers: Record<string, Answer>, id: string) {
  const a = answers[id];

  return a?.type === "noul" ? a.noul : undefined;
}

/**
 * The choice answer `id`.
 *
 * @param answers - A request's answers.
 * @param id - The question id.
 * @returns The answer, or `undefined` when missing or of another type.
 */
export function choice(answers: Record<string, Answer>, id: string) {
  const a = answers[id];

  return a?.type === "choice" ? a : undefined;
}

/**
 * The score answer `id`.
 *
 * @param answers - A request's answers.
 * @param id - The question id.
 * @returns The answer, or `undefined` when missing or of another type.
 */
export function score(answers: Record<string, Answer>, id: string) {
  const a = answers[id];

  return a?.type === "score" ? a : undefined;
}
