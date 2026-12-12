---
paths:
  - "src/mod/cache/**"
  - "src/mod/state/**"
  - "src/mod/register.ts"
  - "src/mod/phase3.test.ts"
---

# Cache countdown

None needs jev-api: the work runs before the readiness guard of `turn.step`/`turn.complete` (hook wiring: `register-hooks.md`).

## Countdown

- `cacheWatch` (`src/mod/cache/countdown.ts`) wraps `next` in `turn.step`: a main-loop response with `usage` (the step always runs on the chat's own model) sets `cacheExpires = now + TTL`, in a try/catch (a cosmetic feature never fails the step).
- TTL is the assumed 1 hour: Claude Code reports a step's usage without `cache_creation`, so `cacheTtlOf` stays dormant and a 5-minute cache (API key, Bedrock/Vertex/Foundry, a subscription past its limit) is not detected: its countdown runs 55 minutes long and its auto-compact waits 45 minutes long. Do not infer 5m from a cold re-write: a prefix change on a 1-hour account looks the same.
- A 15 s `$.clock.every` (started in `session.start`, cancelled and restarted there; a reload re-raises `session.start`) runs `cacheTick`, which redraws the band when the minute changed.
- `resetCache` resets the countdown from `session.start` and `session.end` (`session.end` also resets the first-turn estimates, the band and `autoOff`).

## Known limit: a hook above refusing a core read

`turn.step` calls `$.session.messages`, `$.session.cwd` and the summary `$.model.complete` before `next`. A hook above jevfort that refuses one of them skips jevfort's whole `turn.step` hook for that step, including the `cacheWatch` wrap: the countdown keeps the previous response's expiry. Not guarded (it needs another plugin refusing core reads); the step itself is unaffected.

## Removed in 0.17.0

The auto-compact before the cache goes cold, the task-end compaction and the forced context-fill compaction (`autoCompactPercent`, `taskCompactPercent`, `forceCompactPercent`, `compact-due.ts`, `src/mod/compact/`) are gone, with the `Io.compact` closure and the compaction flags of the cache state. jevfort registers no `session.compact` hook either (0.16.0: `cc-plugin-sec-default` passes it past every user-tier hook).
