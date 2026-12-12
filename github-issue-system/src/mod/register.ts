import type { On } from "claude-code";

/**
 * Registers the module's hooks.
 *
 * @param on - The engine's hook registrar.
 */
export function register(on: On) {
  on("session.start", function onSessionStart(_$, e, next) {
    return next(e);
  });
}
