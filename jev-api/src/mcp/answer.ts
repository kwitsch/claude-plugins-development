import type { Json } from "../shared/basics.js";
import type { HttpEnv } from "../shared/http.js";
import { askHaiku, HAIKU_MAX_CHARS } from "./haiku.js";
import { parseInput } from "./input.js";
import { answerJev } from "./jev.js";
import { DEFAULT_OVERFLOW } from "./options.js";
import { cutState } from "./size/cut.js";
import { loadKnowledge } from "./size/knowledge.js";
import type { Knowledge } from "./size/knowledge.js";
import { DEFAULT_TIMEOUT_S, seconds } from "./timeout.js";
import type { Deps, ToolResult } from "./types.js";
import { fail, message } from "./util.js";

/**
 * Answers one `request` call: validation first (no I/O before it), then the defaults (the only place they apply), then
 * Haiku alone without Jev access, else the System One request with its preflight, overflow modes and Haiku takeover.
 *
 * @param args - The call's arguments.
 * @param config - The server's own env values, read once at start.
 * @param know - What the process learned about the size limits (one per process).
 * @param deps - The injected I/O.
 * @param signal - Aborts when the call is cancelled (`notifications/cancelled`).
 * @returns The answers as a JSON array, or an error text starting with `request: `.
 */
// oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
export async function answerRequest(args: Record<string, Json>, config: HttpEnv, know: Knowledge, deps: Deps, signal: AbortSignal): Promise<ToolResult> {
  try {
    const input = parseInput(args);

    if (typeof input === "string") {
      return fail(input);
    }

    const timeoutMs = Math.max(1, Math.round((seconds(args["timeout"]) ?? DEFAULT_TIMEOUT_S) * 1000));
    const mode = input.overflow ?? DEFAULT_OVERFLOW;

    if (signal.aborted) {
      return fail("the call was abandoned");
    }

    if (!config.key && !config.base && !config.jevUrl) {
      return await askHaiku(deps.runClaude, cutState(input.state, HAIKU_MAX_CHARS), input.questions, timeoutMs, signal);
    }

    loadKnowledge(know, deps.densityFile);

    return await answerJev(deps, input, mode, config, timeoutMs, signal, know);
  } catch (error) {
    return fail(message(error));
  }
}
