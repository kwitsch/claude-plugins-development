# smart-compact

Mod-only plugin (`src/mod/register.ts`, the only module that touches `$`). It decides when the conversation is compacted; the engine's own auto-compact only fires at the window's edge.

## Behaviour

- **Auto-compact switch** (`switchAutoCompactOff`, `config.set` hook): at `session.start` a `/config` row `autoCompact` that reads true is set to false with `$.config.set` (row found through `$.config.list()`; this plugin's own set skips its own hook). A person turning it on in `/config` is answered with off (`next({ ...e, value: false })`). Only when the engine denies it (a row locked by managed settings) or the call fails, a toast (`AUTO_COMPACT_WARNING`) says it could not be switched off.
- **Tool `compact`** (`mcp__smart-compact__compact`, deferred, registered at `session.start` and retried at `turn.start`): `$.session.compact` rejects while a turn runs, so the call only stores `mem.requested` (optional `instructions`, <= 2000 code points) and tells the model to end its turn. At the next main `turn.complete` that is an answer the mod compacts and then submits `CONTINUE_AFTER_COMPACT` (also when the compaction was skipped or failed, so a skill never stalls); an aborted, errored or refused turn drops the request. Two calls in one turn join their instructions. Refused for subagents.
- **Cold cache** (`cold_cache`, default 20): every `session.measure` that changed `promptCache`, and every main `turn.complete` (`armFromUsage`), arms one timer (`coldCacheDelay`) for the moment 10 minutes of the 1-hour cache are left (a 5-minute cache is ignored: no timer). When it fires and no turn runs, the fill is read again; a fill >= `cold_cache` compacts, once per `expiresAt` (`mem.compactedFor`). A turn start cancels the timer.
- **Weak limit** (`weak_limit`, default 60): at a main turn end that is an answer, with no tracked background work, a fill >= the limit compacts.
- **Hard limit** (`hard_limit`, default 95): the same, background work or not.
- A limit of 0 turns its rule off. Options are clamped to 0..100 (`limits.ts`).

- **Cache countdown** (moved from jevfort), drawn as the prompt hint's `tail`: every `session.measure` stores the fill (`e.context.percent`, `undefined` when not a finite number) in `mem.percent`; one that changed `promptCache` stores `mem.countdown` (`expiresAt`, only for the 1-hour cache as the engine reports it). A measure that changed `promptCache` or `context`, the 15 s `$.clock.every` tick and any successful compaction run `refreshView`, which builds the text (`hintTail`) and redraws (`$.ui.invalidate("ui.render")`) only when it changed; the tick makes no `$.session.usage()` read. A synchronous `ui.render` hook on `PromptHint` sets `props.tail` only (never `hint`), makes no `$` call, calls `next` exactly once and keeps a tail another hook set before it in front, appending two spaces (`TAIL_GAP`) and the text. Text: parts joined by `•`: `context <N>%` (rounded; always shown, `context 0%` while the fill is missing or rounds to 0, e.g. before the first prompt or right after a compaction; `session.start` runs one `refreshQuietly` so it shows from the start) and the cache part (left out while no 1-hour cache is or was known, e.g. before the first prompt): `cache <M>m` (whole minutes, floored, 0 under a minute), `cache cold` once the 1-hour cache lapsed without a compaction, or `compacted` after any successful compaction (`mem.countdown.compacted`) until the next `promptCache` measure, which brings the minutes back; every successful compaction also clears `mem.percent`. No colour: the terminal draws `tail` dim, and only the terminal draws it (desktop and mobile show no countdown).

## Modules

- `countdown.ts` (the hint tail's text, pure), `limits.ts` (the three thresholds from `userConfig`), `policy.ts` (`turnEndTrigger`, `coldCacheDue`, `coldCacheDelay`: pure), `tool.ts` and `texts.ts` (the tool spec, its input parser, every user- and model-facing text), `background.ts` (copy of decide's tracker of background Agent/Bash/Monitor/Workflow work, read from `session.append`).
- A compaction runs once at a time (`mem.queued`), through `$.session.waitUntil` so `claude -p` waits for it; `mem.epoch` keeps a compaction that outlives a session reset from clearing the flag of a newer one; a failed or skipped one leaves a debug line.

## Decisions to keep

- The user wrote "remaining hours Cache TTL < 10 minutes"; read as: remaining cache time under 10 minutes. Only the 1-hour cache is considered (owner decision): with a 5-minute cache there is no countdown and no cold-cache compaction.
- Overlaps jevfort's cache and context compaction (`autoCompactPercent`, `forceCompactPercent`); run only one of the two, or both compact.
