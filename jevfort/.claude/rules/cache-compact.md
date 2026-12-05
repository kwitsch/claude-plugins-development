---
paths:
  - "src/hooks/cache.ts"
  - "src/hooks/compact-due.ts"
  - "src/hooks/register.ts"
  - "src/hooks/pure.test.ts"
  - "claude-tests/cache.test.ts"
  - "claude-tests/phase3.test.ts"
---

# Cache countdown, auto-compact and compaction

None needs jev-api: the work runs before the readiness guard of `turn.step`/`turn.complete` (hook wiring: `register-hooks.md`).

## Countdown

- `cacheWatch` wraps `next` in `turn.step`: a main-loop response with `usage` (the step always runs on the chat's own model) sets `cacheExpires = now + TTL`, in a try/catch (a cosmetic feature never fails the step).
- TTL is the assumed 1 hour: Claude Code reports a step's usage without `cache_creation`, so `cacheTtlOf` stays dormant and a 5-minute cache (API key, Bedrock/Vertex/Foundry, a subscription past its limit) is not detected: its countdown runs 55 minutes long and its auto-compact waits 45 minutes long. Do not infer 5m from a cold re-write: a prefix change on a 1-hour account looks the same and would compact a warm chat.
- A 15 s `$.clock.every` (started in `session.start`, cancelled and restarted there; a reload re-raises `session.start`) runs `cacheTick`, which redraws the band when the minute changed.
- `resetCache` resets the countdown from `session.start` and `session.end` (`session.end` also resets the first-turn estimates, the band and `autoOff`).

## Auto-compact before the cache goes cold

- With `autoCompactPercent > 0` (default 20), `cacheTick` runs `$.command.run({ command: "compact" })` once per cache period when `compactDue(expires, now, cacheTtl)` holds (`compact-due.ts`: on the assumed `1h` lifetime at most `CACHE_COMPACT_WINDOW_MS` (10 minutes) left, edge inclusive; on `5m` only once cold; cold also counts on `1h` as the fallback for a window a running turn or a late timer missed; `expires <= 0` is never due), no main-loop turn runs (`turnRunning`), `$.session.usage().context.percent` is at or above the option and `cacheCompacted` is unset (read again after the await: ticks overlap, and `cacheExpires !== expires` is re-checked too). The engine queues it until the session is idle and keeps the promise pending until it ran; a refusal is not retried. The next main-loop response resets `cacheCompacted`. When the command resolves (it also resolves when nothing was compacted, and a refusal can resolve too: the built engine does not tell them apart, so a refused auto-compact also hides the countdown until the next response; a rejection changes nothing) and no turn started and no response landed meanwhile (`cacheExpires` is still the snapshot), `cacheTick` sets `cacheExpires = 0` and hides the countdown at once (`showMinutes($, null)`): the old window never compacts the new chat. A `/compact` the user runs or Claude Code starts leaves the countdown running until the next response.
- `turnRunning` is set at the first `turn.step` and cleared in `turn.complete`; the prompt-submit phase before it is not covered, so a due tick there queues `/compact` behind the user's prompt.
- It does not consult Claude Code's own Auto-compact setting (`plugin/README.md` says so). Author decisions, do not re-flag: this, the assumed 1-hour TTL and the uncovered prompt-submit phase.
- Not verified live: `$.command.run` from a timer callback (read from the binary: queued as a plugin-origin prompt entry); the mod tests cover it.
- Not verified live: that a compaction (a `/compact` command, not a `turn.step`) never passes `cacheWatch` with `usage`. If it did, it would reset `cacheExpires` and `cacheCompacted` and allow a second compaction at the next window; the cold-only version made the same assumption.

## Context-fill compaction

- `contextCompact` asks the task-end question (`taskEndQuestion`) as its own request.
- Its `compactQueued` is also cleared when its `$.command.run("compact")` resolves (engine fact: root `claude-code-hook-facts.md`), so a later full turn end compacts again; there is no `session.compact` hook.

## No `session.compact` hook

jevfort registers none (removed in 0.16.0). The built-in `cc-plugin-sec-default` passes `session.compact` on past every user-tier hook (debug log: `jevfort: session.compact bypassed by cc-plugin-sec-default (tier user); beneath runs`), so the Jev keep/drop ranking, the Haiku summary (`compaction`, `haikuCompact`) and the `cacheExpires = 0` reset in it never ran; core compacts on its own. Seen with a manual `/compact` in `claude -p`. Nothing in a mod gets past that tier, and classic `PreCompact`/`PostCompact` hooks cannot replace a summary or change the compaction input (Pre can only block), so those two features have no replacement. The countdown reset after an auto-compact lives in `cacheTick`.

## Known limit: a hook above refusing a core read

`turn.step` calls `$.session.messages`, `$.session.cwd` and the summary `$.model.complete` before `next`. A hook above jevfort that refuses one of them skips jevfort's whole `turn.step` hook for that step, including the `cacheWatch` wrap: the countdown keeps the previous response's expiry and auto-compact may run up to the cache lifetime early. Not guarded (it needs another plugin refusing core reads); the step itself is unaffected.
