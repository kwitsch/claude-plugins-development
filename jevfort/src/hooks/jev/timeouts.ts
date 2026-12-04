/** The first pause after a timeout of Jev, in ms; it doubles with every further timeout up to {@link MAX_PAUSE_MS}. */
export const PAUSE_MS = 30_000;

/** The longest pause after repeated timeouts of Jev, in ms. */
export const MAX_PAUSE_MS = 600_000;

/** The local budget of one `askJev` (its one request call) before Claude Code's own behaviour wins, in ms. */
export const TIMEOUT_MS = 4000;

/** The HTTP timeout jevfort gives an interactive jev-api call, in seconds (jev-api's `timeout` input): the {@link TIMEOUT_MS} budget, so the request ends with it and not a second after. */
export const JEV_API_TIMEOUT_S = 4;
