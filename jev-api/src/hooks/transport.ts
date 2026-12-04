import { named } from "../shared/basics.js";
import type { Json } from "../shared/basics.js";
import { sendRequest } from "../shared/http.js";
import type { DoFetch, HttpEnv, Outcome } from "../shared/http.js";
import type { Engine, McpResult } from "./engine-types.js";
import { isRecord } from "./guards.js";
import { json, message } from "./util.js";

/** This plugin's name: the origin of its own calls in `tool.check`, and part of its server's tool names. */
export const PLUGIN = "jev-api";

const SERVER_KEY = "http";

/** What the full names of the server's tools start with: `mcp__plugin_<plugin>_<key>__`. */
export const SERVER_TOOL_PREFIX = `mcp__plugin_${PLUGIN}_${SERVER_KEY}__`;

const RETRY_CONNECT_MS = 60_000;

const SERVER_GUARD_MS = 1500;

const CONNECT_WAIT_MS = 3000;

/** The mod's state about the transport server, one per module instance. */
export type Link = {
  /** The namespaced server name `$.mcp.call` takes; undefined while the server is not available. */
  server: string | undefined;
  /** When the next connect may be tried (ms since epoch of the engine's clock). */
  retryAt: number;
  /** Calls made so far: part of the next call id. */
  counter: number;
  /** Whether the outage in progress was logged already. */
  logged: boolean;
  /** The connect in progress: concurrent calls share it. */
  connecting: Promise<string | undefined> | undefined;
};

/**
 * A fresh link: no server known yet, nothing logged.
 *
 * @returns The link.
 */
export function newLink() {
  return { server: undefined, retryAt: 0, counter: 0, logged: false, connecting: undefined };
}

type Stop = {
  stop: Promise<"timeout" | "aborted">;
  done(): void;
};

function stopOn($: Engine, ms: number, signal: AbortSignal) {
  let timer: { cancel(): void } | undefined;
  let onAbort: (() => void) | undefined;

  const stop = new Promise<"timeout" | "aborted">((resolve) => {
    timer = $.clock.after(ms, () => resolve("timeout"));

    if (signal.aborted) {
      resolve("aborted");
    } else {
      onAbort = () => resolve("aborted");

      signal.addEventListener("abort", onAbort, { once: true });
    }
  });

  return {
    stop,
    done: () => {
      timer?.cancel();

      if (onAbort) {
        signal.removeEventListener("abort", onAbort);
      }
    },
  };
}

// oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
function timedOut(ms: number): Outcome {
  return { kind: "error", code: "timeout", message: `timeout after ${ms}ms` };
}

const ABANDONED = { kind: "error", code: "aborted", message: "the call was abandoned" } as const satisfies Outcome;

// oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
function fetchViaEngine($: Engine, timeoutMs: number, signal: AbortSignal): DoFetch {
  return async (url, init) => {
    let wait: Stop | undefined;

    try {
      const request = $.http.fetch(url, init);

      // oxlint-disable-next-line landmines/no-silent-catch -- late rejection of an already answered call: only keep it from going unhandled
      request.catch(() => undefined);

      wait = stopOn($, timeoutMs, signal);

      const res = await Promise.race([request, wait.stop]);

      if (res === "timeout") {
        throw named("TimeoutError", `timeout after ${timeoutMs}ms`);
      }

      if (res === "aborted") {
        throw named("AbortError", ABANDONED["message"]);
      }

      return { status: res.status, text: res.text };
    } finally {
      wait?.done();
    }
  };
}

/**
 * The engine's clock, or the system clock when the engine's is not there.
 *
 * @param $ - The engine.
 * @returns Milliseconds since the epoch.
 */
export async function now($: Engine) {
  try {
    return await $.clock.now();
  } catch {
    return Date.now();
  }
}

function logOutage($: Engine, link: Link, reason: string) {
  if (link.logged) {
    return;
  }

  link.logged = true;

  try {
    // oxlint-disable-next-line landmines/no-silent-catch -- a failed log line must not fail the hook
    void Promise.resolve($.ui.log(`jev-api: HTTP server not available, using $.http.fetch: ${reason}`)).catch(() => undefined);
  } catch {
  }
}

async function markDown($: Engine, link: Link, reason: string) {
  link.server = undefined;

  link.retryAt = (await now($)) + RETRY_CONNECT_MS;

  logOutage($, link, reason);
}

async function ensureServer($: Engine, link: Link) {
  if (link.server !== undefined) {
    return link.server;
  }

  if ((await now($)) < link.retryAt) {
    return undefined;
  }

  link.connecting ??= (async () => {
    let reason = "not connected";
    let timer: { cancel(): void } | undefined;
    let started = false;

    try {
      const connect = Promise.resolve($.mcp.connect(SERVER_KEY));

      started = true;

      // oxlint-disable-next-line landmines/no-silent-catch -- late rejection of an already answered call: only keep it from going unhandled
      connect.catch(() => undefined);

      const late = new Promise<undefined>((resolve) => {
        timer = $.clock.after(CONNECT_WAIT_MS, () => resolve(undefined));
      });

      const c = await Promise.race([connect, late]);

      if (c === undefined) {
        reason = `no answer within ${CONNECT_WAIT_MS} ms`;
      } else if (c.isConnected && typeof c.server === "string" && c.server !== "") {
        link.server = c.server;
        link.logged = false;

        return c.server;
      } else {
        reason = c.message ?? reason;
      }
    } catch (error) {
      if (!started && error instanceof TypeError) {
        link.retryAt = Number.MAX_SAFE_INTEGER;

        return undefined;
      }

      reason = message(error);
    } finally {
      timer?.cancel();
    }

    await markDown($, link, reason);

    return undefined;
  })().finally(() => {
    link.connecting = undefined;
  });

  return link.connecting;
}

function isOutcome(sc: Record<string, Json>): sc is Outcome & Record<string, Json> {
  if (sc["kind"] === "ok") {
    return typeof sc["status"] === "number" && typeof sc["text"] === "string";
  }

  if (sc["kind"] === "http") {
    return typeof sc["status"] === "number";
  }

  return sc["kind"] === "error" && typeof sc["code"] === "string" && typeof sc["message"] === "string";
}

// oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
function readOutcome(r: McpResult | null | undefined): Outcome | undefined {
  if (!isRecord(r)) {
    return undefined;
  }

  const t = Array.isArray(r.content) ? r.content.find((c: unknown) => isRecord(c) && c["type"] === "text" && typeof c["text"] === "string") : undefined;
  const text = isRecord(t) && typeof t["text"] === "string" ? t["text"] : undefined;
  const sc = isRecord(r.structuredContent) ? r.structuredContent : text === undefined ? undefined : json(text);

  if (isRecord(sc) && isOutcome(sc)) {
    return sc;
  }

  return r.isError === true && text !== undefined ? { kind: "error", code: "network", message: text.replace(/^request: /, "") } : undefined;
}

async function callServer($: Engine, server: string, callId: string, state: string, questionsObject: Record<string, Json>, timeoutMs: number, signal: AbortSignal) {
  let wait: Stop | undefined;

  const cancel = () => {
    try {
      // oxlint-disable-next-line landmines/no-silent-catch -- fire-and-forget cancel: nothing to do when it fails
      void Promise.resolve($.mcp.call(server, "cancel", { callId })).catch(() => undefined);
    } catch {
    }
  };

  try {
    const call = new Promise<McpResult>((resolve) => {
      resolve($.mcp.call(server, "request", { callId, state, questions: questionsObject, timeoutMs }));
    }).then(
      (value) => ({ value }),
      (error: unknown) => ({ error }),
    );

    wait = stopOn($, timeoutMs + SERVER_GUARD_MS, signal);

    const r = await Promise.race([call, wait.stop]);

    if (r === "timeout") {
      cancel();

      return timedOut(timeoutMs);
    }

    if (r === "aborted") {
      cancel();

      return ABANDONED;
    }

    if ("error" in r) {
      return { down: message(r.error) };
    }

    return readOutcome(r.value) ?? { down: "the server's answer was not usable" };
  } finally {
    wait?.done();
  }
}

/**
 * Sends one System One request: through the transport server while it is available, else through `$.http.fetch`.
 * The server reads its configuration from its own environment, the same one `env` was read from. A server that fails (cannot connect, the call throws, an answer that is no outcome) is marked down for
 * {@link RETRY_CONNECT_MS} and the call goes out through the fetch path instead.
 *
 * @param $ - The engine.
 * @param link - The transport state.
 * @param env - The env values, trimmed (used by the fetch path only: the server reads its own environment).
 * @param state - The text the questions are about.
 * @param questionsObject - The `questions` of the request body.
 * @param timeoutMs - How long the request may take.
 * @param signal - Aborts when the call is abandoned.
 * @returns The outcome; never rejects.
 */
export async function sendOutcome($: Engine, link: Link, env: HttpEnv, state: string, questionsObject: Record<string, Json>, timeoutMs: number, signal: AbortSignal) {
  const started = await now($);

  const gate = stopOn($, timeoutMs, signal);

  const server = await Promise.race([ensureServer($, link), gate.stop]).finally(() => gate.done());

  if (server === "timeout") {
    return timedOut(timeoutMs);
  }

  if (server === "aborted") {
    return ABANDONED;
  }

  if (server !== undefined) {
    const n = ++link.counter;

    const callId = `${(await now($)).toString(36)}-${n}`;

    if (signal.aborted) {
      return ABANDONED;
    }

    const left = timeoutMs - ((await now($)) - started);

    if (signal.aborted) {
      return ABANDONED;
    }

    if (left < 1) {
      return timedOut(timeoutMs);
    }

    const outcome = await callServer($, server, callId, state, questionsObject, Math.round(left), signal);

    if (!("down" in outcome)) {
      return outcome;
    }

    await markDown($, link, outcome.down);
  }

  if (signal.aborted) {
    return ABANDONED;
  }

  const left = timeoutMs - ((await now($)) - started);

  if (signal.aborted) {
    return ABANDONED;
  }

  if (left < 1) {
    return timedOut(timeoutMs);
  }

  return sendRequest(env, state, questionsObject, fetchViaEngine($, Math.round(left), signal));
}
