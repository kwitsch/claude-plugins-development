# smart-compact Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans.

**Goal:** the `smart-compact` plugin of the spec. **Spec:** `docs/superpowers/specs/2026-12-12-smart-compact-design.md`.

**Architecture:** one mod; pure policy modules (`limits.ts`, `policy.ts`, `tool.ts`, `texts.ts`, `background.ts`) under `register.ts`, which holds every `$` call.

## Tasks

1. Scaffold `smart-compact/` (package.json with `userConfig` `cold_cache`/`weak_limit`/`hard_limit`, tsdown config, hooks template). Verify: `pnpm --filter smart-compact build`.
2. Policy: `limitsFrom`, `turnEndTrigger`, `coldCacheDue`, `coldCacheDelay`. Verify: kit tests for each limit and both cache lifetimes.
3. Tool: `COMPACT_SPEC`, `parseCompactInput`; queue at `tool.call`, compact at `turn.complete`, continue prompt. Verify: queued tool test.
4. Warning toast at `session.start` and `config.set` (`autoCompact`).
5. Cold-cache timer from `session.measure`; held back by a running turn.
6. Wiring: root `vitest.config.mts` exclude, `.claude/rules/lint-config.md`, CLAUDE.md, README. Verify: `pnpm lint`, `pnpm -r test`, `claude plugin validate smart-compact/plugin`.

## Review Focus

Compaction refused or skipped; tool called by a subagent; background work tracked across the weak limit; 5-minute cache; a turn start while the timer is armed.
