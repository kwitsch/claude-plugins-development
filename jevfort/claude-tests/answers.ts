import type { Asked, Jev } from "./types.js";
import type { Dict } from "./world.js";

export const easy = { type: "score", score: 0.2, probabilities: { "0": 0.85, "1": 0.1, "2": 0.05, "3": 0 }, confidence: 0.8 };

export const scored = (score: number, confidence = 0.9) => ({ type: "score", score, probabilities: {}, confidence });
export const mech = (p: number) => ({ type: "noul", noul: p });

/**
 * A fake Jev answering by question id; a question not listed gets the neutral answer.
 *
 * @param answers - The answers by question id.
 * @returns The fake.
 */
export const byId = (answers: Record<string, Dict>): Jev => (q) => answers[q.id];

/**
 * The ids of the questions asked so far, in call order.
 *
 * @param sent - The questions the fake saw.
 * @returns Their ids.
 */
export const ids = (sent: Array<Asked>) => sent.map((q) => q.id);

/**
 * A fake Jev answering by question id, one answer set per request call (one `askJev`) in call order.
 *
 * @param rounds - One answer set per call, by question id; the last repeats, and a number is an HTTP error status for
 * that whole call.
 * @returns The fake.
 */
export const inOrder = (...rounds: Array<Record<string, Dict> | number>): Jev => (q) => {
  const round = rounds[Math.min(q.call, rounds.length - 1)];

  return typeof round === "number" ? round : round[q.id];
};
