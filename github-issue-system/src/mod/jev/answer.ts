import { isRecord } from "../text.js";

/** One parsed jev answer. */
export type JevAnswer = { type: "choice"; choice: string; probabilities: Record<string, number> } | { type: "noul"; noul: number };

const isProbability = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1;

function parseOne(raw: unknown, type: JevAnswer["type"]) {
  if (!isRecord(raw) || raw["type"] !== type) {
    return undefined;
  }

  if (type === "noul") {
    const p = raw["noul"];

    return isProbability(p) ? ({ type, noul: p } satisfies JevAnswer) : undefined;
  }

  const choice = raw["choice"];
  const probabilities = raw["probabilities"];

  if (typeof choice !== "string" || !isRecord(probabilities) || !Object.hasOwn(probabilities, choice)) {
    return undefined;
  }

  const entries = Object.entries(probabilities);

  return entries.every(([, v]) => isProbability(v)) ? ({ type, choice, probabilities: Object.fromEntries(entries.map(([k, v]) => [k, Number(v)])) } satisfies JevAnswer) : undefined;
}

/**
 * Parses jev-api's answer text: a JSON array with one answer per asked question, in order, each of the asked type
 * (`choice`: a `choice` that is a key of `probabilities`, every probability in [0, 1]; `noul`: a probability).
 *
 * @param text - The tool's text result.
 * @param types - The asked question types, in order.
 * @returns The answers, or undefined for any other shape.
 */
export function parseAnswers(text: string, types: ReadonlyArray<JevAnswer["type"]>) {
  let list: unknown;

  try {
    list = JSON.parse(text);
  } catch {
    return undefined;
  }

  if (!Array.isArray(list) || list.length !== types.length) {
    return undefined;
  }

  const out: Array<JevAnswer> = [];

  for (const [i, type] of types.entries()) {
    const a = parseOne(list[i], type);

    if (a === undefined) {
      return undefined;
    }

    out.push(a);
  }

  return out;
}

/**
 * Reads a `$.tool.call` result as text: a refusal or an error is no text.
 *
 * @param r - What `$.tool.call` resolved to.
 * @returns `{ text }` or `{ error }`.
 */
export function toolText(r: unknown) {
  if (!isRecord(r)) {
    return { error: "no result" };
  }

  if (typeof r["deny"] === "string") {
    return { error: r["deny"] };
  }

  const result = r["result"];
  const parts = Array.isArray(result) ? result.map((p: unknown) => (isRecord(p) && typeof p["text"] === "string" ? p["text"] : "")).join("") : "";
  const text = typeof r["text"] === "string" && r["text"] !== "" ? r["text"] : typeof result === "string" ? result : parts;

  if (r["isError"] === true) {
    return { error: text === "" ? "tool error" : text };
  }

  return text === "" ? { error: "no result" } : { text };
}

/**
 * Reads a jev-api `$.tool.call` result: the parsed answers, or why there are none.
 *
 * @param r - What `$.tool.call` resolved to.
 * @param types - The asked question types, in order.
 * @returns `{ answers }`, or `{ error }`.
 */
export function readJev(r: unknown, types: ReadonlyArray<JevAnswer["type"]>) {
  const read = toolText(r);
  const answers = read.text === undefined ? undefined : parseAnswers(read.text, types);

  return answers === undefined ? { answers, error: read.error ?? `wrong shape: ${read.text ?? ""}` } : { answers, error: "" };
}

/** The probability a jev choice needs to count: at least this, and the highest of all options. */
export const JEV_TOP = 0.7;

/**
 * jev's choice when its probability is at least `JEV_TOP` and the highest of all options.
 *
 * @param a - One jev answer.
 * @returns The confident choice, or undefined.
 */
export function topChoice(a: JevAnswer | undefined) {
  if (a?.type !== "choice") {
    return undefined;
  }

  const p = a.probabilities[a.choice];
  const highest = Object.entries(a.probabilities).every(([k, v]) => k === a.choice || v < p);

  return p !== undefined && p >= JEV_TOP && highest ? a.choice : undefined;
}
