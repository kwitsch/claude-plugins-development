/** The `askJev` budget in milliseconds while jev-api has no Jev access configured and Haiku answers: jev-api runs Haiku through the Claude Code AI SDK provider, which starts a `claude` child of its MCP server, slower than System One (start-up included). */
export const HAIKU_TIMEOUT_MS = 15_000;
/** jev-api's `timeout` input in seconds in that case: just under {@link HAIKU_TIMEOUT_MS}, so jev-api answers at its deadline, before jevfort stops waiting. */
export const HAIKU_API_TIMEOUT_S = 14;
