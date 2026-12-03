---
paths:
  - "src/hooks/policy.ts"
  - "src/hooks/candidates.ts"
  - "claude-tests/policy.test.ts"
  - "claude-tests/candidates.test.ts"
  - "claude-tests/effort-fixture.test.ts"
---

# Effort estimate

- `estimateEffort` (`policy.ts`) is the single effort rule of step 0 and step effort; its two questions go out with the
  other step-0 questions in the same request call. Upstream's difficulty->effort mapping and its difficulty question are
  gone.
- Rule, calibrated on `claude-tests/fixtures/effort-scores.ts` (numbers in the `MECHANICAL_FROM`/`EFFORT_CUTS` comments,
  history in `development/wiki/plugins/jevfort/evaluations/EVALUATION-2026-11-15-live-notes.md`): p >= `MECHANICAL_FROM` gives `minEffort`; a missing or
  non-finite score gives the unclamped `defaultEffort`; otherwise `effortLevel(score)`, rounded and clamped.
- The score's confidence is NOT checked: the discarded scores were as accurate as the kept ones, and a threshold
  dropped every `high`/`xhigh` prompt.
- No model bias (never validated, it shifted the calibrated cuts per model): the same score gives every model the same
  level, and `estimateEffort` never reads `EstimateBounds.model`. The cuts are for `d1-3b` and were not re-measured for
  jev-api's Haiku fallback, which jev-api calibrates toward Jev on its side (`jev-api/.claude/rules/haiku-fallback.md`).
- `claude-tests/effort-fixture.test.ts` pins the acceptance numbers (A1 to A5).
- Opus/Sonnet sessions are estimated every turn; Haiku/Fable sessions only on each loop's first turn, whose estimate is
  then held while the session effort is unchanged. A model switch starts a new first turn.
- With `stepEffort` (default off) Opus/Sonnet steps k > 0 add `stepEffortQuestion` to the step's Jev request (delta since
  Jev's last effort answer of the turn), scored with `STEP_EFFORT_CUTS` (not `EFFORT_CUTS`: a delta scores lower than a
  request); a failed Jev request turns the scoring off for the rest of the turn (`turn.stepOff`, session effort); never
  on Haiku/Fable; its answer is unused on a
  taken or bypassed step. [step effort](../../../development/wiki/plugins/jevfort/design/step-effort.md)
- Standing user decisions (2026-11-08, PR #53; do not re-flag in reviews): the every-turn / first-turn split above; a
  first Haiku/Fable turn whose estimate failed is not retried (`firstTurns` is written before Jev is asked, later turns
  of that loop run at the session effort); the estimate is clamped to `minEffort`..`maxEffort` also when the session
  effort lies above `maxEffort`.
- Bounds: options `minEffort`/`maxEffort`; invalid or inverted values fall back to `low`/`xhigh`.
- `words()` (`candidates.ts`) normalizes to NFC and splits at `[^\p{L}\p{M}\p{N}]`, so umlauts (also NFD-typed) and
  vowel signs survive; German prompts still share few words with English skill descriptions.
