import { asRecord, isRecord } from "./records.ts";
import type { Asked } from "./types.ts";

const asText = (v: unknown) => (typeof v === "string" ? v : undefined);

/** The criteria of a question as option key to text (entries that are not text are dropped). */
export const criteriaOf = (q: { criteria?: unknown } | undefined): Record<string, string> => Object.fromEntries(Object.entries(asRecord(q?.criteria)).filter((entry): entry is [string, string] => typeof entry[1] === "string"));

/** The questions of a request call, read from its raw input. */
export const questionsOf = (v: unknown) => (Array.isArray(v) ? v.filter(isRecord).map((b) => ({ type: typeof b["type"] === "string" ? b["type"] : "", instructions: typeof b["instructions"] === "string" ? b["instructions"] : "", criteria: b["criteria"] })) : []);

/**
 * The parsed `state` of the i-th question asked.
 *
 * @param sent - The questions the fake saw.
 * @param i - The question's index in `sent`.
 * @returns The state object.
 */
export const stateOf = (sent: Array<Asked>, i: number) => {
  const raw: unknown = JSON.parse(sent[i].state);
  const state = asRecord(raw);

  return { request: asText(state["request"]) ?? "", previous_reply: asText(state["previous_reply"]), effort: asText(state["effort"]), delta: Array.isArray(state["delta"]) ? state["delta"].filter(isRecord) : undefined };
};

/**
 * The `recent` rows of the state of the first question asked.
 *
 * @param sent - The questions the fake saw.
 * @returns The rows.
 */
export const recentOf = (sent: Array<Asked>) => {
  const raw: unknown = JSON.parse(sent[0].state);
  const recent = asRecord(raw)["recent"];

  return Array.isArray(recent) ? recent.filter(isRecord) : [];
};
