import { expect, test } from "claude-code/testing";
import { MODEL as D1_2B, ROWS as D1_2B_ROWS } from "../../../test/fixtures/effort-scores-d1-2b.ts";
import { MODEL as D1_3B, ROWS as D1_3B_ROWS } from "../../../test/fixtures/effort-scores-d1-3b.ts";
import { EFFORT_ORDER } from "./effort.ts";
import { estimateEffort } from "./estimate.ts";
import { profileOf } from "./profiles.ts";

for (const [model, rows] of [[D1_2B, D1_2B_ROWS], [D1_3B, D1_3B_ROWS]] as const) {
  test(`${model}: its step cuts put at least 24 of 32 deltas on the right level and none off by more than one`, () => {
    const { profile } = profileOf(model);

    const offsets = rows.filter((r) => r.kind === "step").map((r) => {
      const answer = { type: "score", score: r.score, confidence: r.confidence, probabilities: {} } as const;
      const { effort } = estimateEffort(answer, undefined, { model: "opus", defaultEffort: "medium", minEffort: "low", maxEffort: "max" }, { cuts: profile.stepCuts, mechanicalFrom: profile.mechanicalFrom });

      return Math.abs(EFFORT_ORDER.indexOf(effort) - r.label);
    });

    expect(offsets.length).toBe(32);
    expect(offsets.filter((o) => o === 0).length).toBeGreaterThanOrEqual(24);
    expect(Math.max(...offsets)).toBeLessThanOrEqual(1);
  });
}
