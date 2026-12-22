import { expect, test } from "claude-code/testing";
import { ROWS } from "../../../test/fixtures/effort-scores.ts";
import { EFFORT_ORDER, STEP_EFFORT_CUTS } from "./effort.ts";
import { estimateEffort } from "./estimate.ts";

const STEPS = ROWS.filter((r) => r.kind === "step");

test("the step cuts put at least 24 of 32 deltas on the right level and none off by more than one", () => {
  const offsets = STEPS.map((r) => {
    const answer = { type: "score", score: r.score, confidence: r.confidence, probabilities: {} } as const;

    return Math.abs(EFFORT_ORDER.indexOf(estimateEffort(answer, undefined, { model: "opus", defaultEffort: "medium", minEffort: "low", maxEffort: "max" }, STEP_EFFORT_CUTS).effort) - r.label);
  });

  expect(offsets.length).toBe(32);
  expect(offsets.filter((o) => o === 0).length).toBeGreaterThanOrEqual(24);
  expect(Math.max(...offsets)).toBeLessThanOrEqual(1);
});
