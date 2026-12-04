/** The context window of System One in tokens (`n_ctx`, measured live 2026-11-14: a prompt of this many tokens is refused, one less passes). The server's own `n_ctx` replaces it once a rejection reports it. */
export const DEFAULT_CONTEXT_TOKENS = 32_768;

/** The tokens of an otherwise empty request (measured live 2026-11-14), counted on top of the state and the questions. */
export const PROMPT_OVERHEAD_TOKENS = 26;

/** Characters per token assumed before anything is learned: typical text measures 3.3 (minified JS) to 4.8 (English prose), so cuts and messages stay on the safe side. */
export const DEFAULT_DENSITY = 3;

/** The lowest learned characters per token: emoji, `€` and CJK cost one token per UTF-16 unit and no text measured below it. */
export const MIN_DENSITY = 1;

/** The highest characters per token: repetitive text measures 8, nothing real comes near it. */
export const MAX_DENSITY = 8;

/** A prompt under this many tokens teaches nothing: the fixed overhead and the question dominate it. */
export const MIN_SAMPLE_TOKENS = 400;
