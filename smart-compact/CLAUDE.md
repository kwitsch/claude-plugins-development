# smart-compact

Mod-only plugin (`src/mod/register.ts`, the only module that touches `$`). It decides when the conversation is compacted; the engine's own auto-compact only fires at the window's edge.

## Behaviour

- **Auto-compact switch** (`switchAutoCompactOff`, `config.set` hook): at `session.start` a `/config` row `autoCompact` that reads true is set to false with `$.config.set` (row found through `$.config.list()`; this plugin's own set skips its own hook). A person turning it on in `/config` is answered with off (`next({ ...e, value: false })`). Only when the engine denies it (a row locked by managed settings) or the call fails, a toast (`AUTO_COMPACT_WARNING`) says it could not be switched off.
- **Tool `compact`** (`mcp__smart-compact__compact`, deferred, registered at `session.start` and retried at `turn.start`): `$.session.compact` rejects while a turn runs, so the call only stores `mem.requested` (optional `instructions`, <= 2000 code points) and tells the model to end its turn. At the next main `turn.complete` that is an answer the mod compacts and then submits `CONTINUE_AFTER_COMPACT` (also when the compaction was skipped or failed, so a skill never stalls); an aborted, errored or refused turn drops the request. Two calls in one turn join their instructions. Refused for subagents.
- **Cold cache** (`cold_cache`, default 20): every `session.measure` that changed `promptCache`, and every main `turn.complete` (`armFromUsage`), arms one timer (`coldCacheDelay`) for the moment 10 minutes of the 1-hour cache are left (a 5-minute cache is ignored: no timer). When it fires and no turn runs, the fill is read again; a fill >= `cold_cache` compacts, once per `expiresAt` (`mem.compactedFor`). A turn start cancels the timer.
- **Weak limit** (`weak_limit`, default 60): at a main turn end that is an answer, with no tracked background work, a fill >= the limit compacts.
- **Hard limit** (`hard_limit`, default 95): the same, background work or not.
- A limit of 0 turns its rule off. Options are clamped to 0..100 (`limits.ts`).

- **Cache countdown** (moved from jevfort): `session.measure` (changed `promptCache`) stores `mem.countdown` (`expiresAt`, only for the 1-hour cache as the engine reports it); a 15 s `$.clock.every` and each measure run `refreshView`, which redraws (`$.ui.invalidate("ui.render")`) only when the view changed. A `ui.render` hook on `AbovePrompt` draws one row above whatever another plugin draws (`Box` column: row, then `next(e)`; passes while `hasSurvey`). Text `cache <N>m` / `cache <1m` in the normal (dim) colour until 10 minutes before the cold-cache compaction point (10 minutes before the 1-hour cache expires), then `rgb()` blended from yellow to red (`countdownView`, `blend`); `cache cold` in red once lapsed. After the cold-cache compaction ran (`mem.countdown.compacted`) the text is `cache compacted` until the next measure.

## Modules

- `countdown.ts` (view of the countdown, pure), `limits.ts` (the three thresholds from `userConfig`), `policy.ts` (`turnEndTrigger`, `coldCacheDue`, `coldCacheDelay`: pure), `tool.ts` and `texts.ts` (the tool spec, its input parser, every user- and model-facing text), `background.ts` (copy of decide's tracker of background Agent/Bash/Monitor/Workflow work, read from `session.append`).
- A compaction runs once at a time (`mem.queued`), through `$.session.waitUntil` so `claude -p` waits for it; `mem.epoch` keeps a compaction that outlives a session reset from clearing the flag of a newer one; a failed or skipped one leaves a debug line.

## Decisions to keep

- The user wrote "remaining hours Cache TTL < 10 minutes"; read as: remaining cache time under 10 minutes. Only the 1-hour cache is considered (owner decision): with a 5-minute cache there is no countdown and no cold-cache compaction.
- Overlaps jevfort's cache and context compaction (`autoCompactPercent`, `forceCompactPercent`); run only one of the two, or both compact.
