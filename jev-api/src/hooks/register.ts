import type { On } from "./engine-types.js";
import { isOverflow } from "./guards.js";
import { askHaiku, HAIKU_MAX_CHARS } from "./haiku.js";
import { parseInput } from "./input.js";
import { answerJev } from "./jev.js";
import { DEFAULT_OVERFLOW } from "./options.js";
import type { Options } from "./options.js";
import { ensureTools, REGISTER_WAIT_MS } from "./registry.js";
import type { RegState } from "./registry.js";
import { cutState } from "./size/cut.js";
import { loadKnowledge } from "./size/knowledge.js";
import type { Knowledge } from "./size/knowledge.js";
import { DEFAULT_CONTEXT_TOKENS, DEFAULT_DENSITY } from "./size/limits.js";
import { DEFAULT_TIMEOUT_S, seconds } from "./timeout.js";
import { newLink, PLUGIN, SERVER_TOOL_PREFIX } from "./transport.js";
import { TOOL } from "./types.js";
import { fail, message, untilAbort } from "./util.js";

const REQUEST_TOOL = `mcp__${PLUGIN}__${TOOL}`;

/**
 * Registers the module's hooks.
 *
 * @param on - The engine's hook registrar.
 * @param options - The plugin's `userConfig` values; `timeout` is the request timeout in seconds for calls that give
 * none.
 */
export function register(on: On, options?: Options) {
  const fallbackS = seconds(options?.["timeout"]) ?? DEFAULT_TIMEOUT_S;
  const optionOverflow = options?.["overflow"];
  const defaultOverflow = isOverflow(optionOverflow) ? optionOverflow : DEFAULT_OVERFLOW;
  const names = new Set<string>([REQUEST_TOOL]);
  const st: RegState = { names, registered: false, pending: undefined, gen: 0, retryAt: 0, failures: 0, stuck: false };
  const know: Knowledge = { density: DEFAULT_DENSITY, persisted: DEFAULT_DENSITY, samples: 0, nctx: DEFAULT_CONTEXT_TOKENS, loaded: undefined };
  const link = newLink();

  on("session.start", async function onSessionStart($, e, next) {
    try {
      st.gen++;

      st.retryAt = 0;
      st.failures = 0;
      st.stuck = false;

      if (!st.registered) {
        await ensureTools($, st, 5 * REGISTER_WAIT_MS);
      }
    } catch {
    }

    return next(e);
  });

  on("tool.call", async function onToolCall($, e, next) {
    if (!names.has(e.tool)) {
      return next(e);
    }

    try {
      if (!st.registered) {
        try {
          await untilAbort(ensureTools($, st, REGISTER_WAIT_MS), next.signal);
        } catch {
        }
      }

      const input = parseInput(e);

      if (typeof input === "string") {
        return fail(input);
      }

      const [key, base, jevUrl, model] = (await Promise.all([$.env.get("TYPESAFE_API_KEY"), $.env.get("TYPESAFE_BASE_URL"), $.env.get("JEV_URL"), $.env.get("TYPESAFE_DEFAULT_MODEL")])).map((v) => v?.trim() || undefined);

      if (next.signal.aborted) {
        return fail("the call was abandoned");
      }

      const timeoutMs = Math.max(1, Math.round((seconds(e["timeout"]) ?? fallbackS) * 1000));

      if (!key && !base && !jevUrl) {
        return await askHaiku($, cutState(input.state, HAIKU_MAX_CHARS), input.questions, timeoutMs, next.signal);
      }

      await untilAbort(loadKnowledge($, know), next.signal);

      if (next.signal.aborted) {
        return fail("the call was abandoned");
      }

      return await answerJev($, input, input.overflow ?? defaultOverflow, { key, base, jevUrl, model }, timeoutMs, next.signal, know, link);
    } catch (error) {
      return fail(message(error));
    }
  });

  on("tool.check", async function onToolCheck(_$, e, next) {
    if (!e.tool.startsWith(SERVER_TOOL_PREFIX)) {
      return next(e);
    }

    if (next.origin?.plugin === PLUGIN) {
      return { decision: "allow", reason: `${PLUGIN}'s own HTTP transport` };
    }

    return { decision: "deny", reason: `this tool is the internal HTTP transport of the ${PLUGIN} plugin; use ${REQUEST_TOOL}` };
  });
}
