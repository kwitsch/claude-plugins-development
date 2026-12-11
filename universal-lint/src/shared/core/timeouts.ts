export const SPAWN_TIMEOUT_MS = 30_000;

export const TSC_SPAWN_TIMEOUT_MS = 45_000;

export const CARGO_SPAWN_TIMEOUT_MS = 45_000;

export const GIT_TIMEOUT_MS = 10_000;

/**
 * Budget of one tool call (90 s): what a Write/Edit or FileChanged lint of the server may take, per tool call (the
 * `mcp_tool` hook timeout lies above it). Re-derive with hook-design.md "Timeout budget" when hooks.json changes.
 */
export const HOOK_TIMEOUT_MS = 90_000;

export const FILE_CHANGED_BUDGET_MS = HOOK_TIMEOUT_MS - 5000;
