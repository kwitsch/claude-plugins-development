/** A question Jev answers about a `state`, in the shape of one entry of jev-api's `request` input: a yes/no probability, a choice among options, or a score along levels. */
export type Question =
  | { type: "noul"; instructions: string; criteria?: { true?: string; false?: string } }
  | { type: "choice"; instructions: string; criteria: Record<string, string> }
  | { type: "score"; instructions: string; criteria: Array<string> };

/** A yes/no answer: the probability of `true`. */
type NoulAnswer = { type: "noul"; noul: number };

/** A choice answer: the picked option with the probability of every option. */
export type ChoiceAnswer = { type: "choice"; choice: string; probabilities: Record<string, number>; confidence: number };

/** A score answer: a value along the levels with the probability of every level. */
export type ScoreAnswer = { type: "score"; score: number; probabilities: Record<string, number>; confidence: number };

/** Any answer. */
export type Answer = NoulAnswer | ChoiceAnswer | ScoreAnswer;

/** What one `askJev` came back with. */
export type JevResult = { ok: true; answers: Record<string, Answer>; model: string | undefined } | { ok: false; error: string };
