import { expect, test } from "vitest";
import type { ChoiceAnswer } from "../jev/types.ts";
import { pickCandidate } from "./actions.ts";
import type { Candidate } from "./candidates.ts";

const ans = (probabilities: Record<string, number>): ChoiceAnswer => ({ type: "choice", choice: "read a", probabilities, confidence: 0.9 });

test("pickCandidate takes at exactly the threshold, not below it, and not without a probability", async () => {
  const cands: Array<Candidate> = [{ key: "read a", description: "a", tool: "Read", input: {} }];

  expect(pickCandidate(ans({ "read a": 0.85 }), cands, 0.85)).toBeDefined();
  expect(pickCandidate(ans({ "read a": 0.84 }), cands, 0.85)).toBeUndefined();
  expect(pickCandidate(ans({}), cands, 0.85)).toBeUndefined();
  expect(pickCandidate(ans({}), cands, 0)).toBeDefined();
});
