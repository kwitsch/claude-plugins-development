/**
 * The `askJev` budget of a compaction ranking in milliseconds. System One answers a request question by question
 * (about 140 ms each, 30 compaction-sized questions took 4.1 to 5.1 s), and a compaction is off the interactive path. Kept below the engine's 10 s limit per hook (not the 15 s Haiku budget, which applies whenever Haiku answers: an in-flight `$` call stops that clock, live on 2.1.325).
 */
export const COMPACT_TIMEOUT_MS = 9000;
/** jev-api's `timeout` input in seconds for a compaction ranking: {@link COMPACT_TIMEOUT_MS}. */
export const COMPACT_API_TIMEOUT_S = 9;
/** The `askJev` budget in milliseconds while jev-api has no Jev access configured and Haiku answers: jev-api runs Haiku as a `claude -p` child of its MCP server, slower than System One (start-up included). */
export const HAIKU_TIMEOUT_MS = 15_000;
/** jev-api's `timeout` input in seconds in that case: just under {@link HAIKU_TIMEOUT_MS}, so jev-api kills its `claude -p` child before jevfort stops waiting. */
export const HAIKU_API_TIMEOUT_S = 14;
