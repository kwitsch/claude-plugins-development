import type { EngineInterface } from "claude-code";
import { messageOf } from "./text.js";

/**
 * Writes one line to the transcript or to the debug log. A failing write is itself written to the debug log, never thrown.
 *
 * @param $ - The engine.
 * @param text - The line.
 * @param to - Where the line goes; the transcript by default.
 */
export function log($: EngineInterface, text: string, to: "transcript" | "debug" = "transcript") {
  try {
    $.ui.log(text, { to });
  } catch (error) {
    if (to === "transcript") {
      log($, `a log line failed (${messageOf(error)}): ${text}`, "debug");
    }
  }
}

/**
 * Writes one line to the debug log.
 *
 * @param $ - The engine.
 * @param text - The line.
 */
export const debug = ($: EngineInterface, text: string) => log($, text, "debug");
