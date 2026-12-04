#!/usr/bin/env node
import type { CallToolResult, DiscoverResult, Implementation, JSONRPCErrorResponse, JSONRPCRequest, JSONRPCResultResponse, ListToolsResult, ServerCapabilities, Tool } from "@modelcontextprotocol/server";
import { readFileSync } from "node:fs";
import process from "node:process";
import { messageOf, named, sendRequest } from "../shared/http.js";
import type { HttpEnv, Outcome } from "../shared/http.js";

const SERVER_NAME = "jev-api-http";
const DEFAULT_PROTOCOL = "2025-11-25";
const MODERN_PROTOCOL = "2026-07-28";
const VERSION_META_KEY = "io.modelcontextprotocol/protocolVersion";
const CACHE_HINT = { ttlMs: 3_600_000, cacheScope: "public" };
const CAPABILITIES: ServerCapabilities = { tools: {} };

type RequestId = JSONRPCRequest["id"];

const MAX_TIMEOUT_MS = 30_000;
const MAX_BODY_BYTES = 1_048_576;
const MAX_TOMBSTONES = 256;

const TOMBSTONE_MS = (() => {
  const raw = process.env["JEV_API_TOMBSTONE_MS"]?.trim();
  const v = raw ? Number(raw) : Number.NaN;

  return Number.isInteger(v) && v >= 0 ? v : 60_000;
})();

const CALL_ID = /^[A-Za-z0-9._-]{1,64}$/;
const INTERNAL = "Internal transport of the jev-api plugin; calls from the model are refused.";

function readVersion() {
  try {
    const manifest = JSON.parse(readFileSync(new URL("../.claude-plugin/plugin.json", import.meta.url), "utf8")) as { version?: unknown };

    return typeof manifest.version === "string" ? manifest.version : "0.0.0";
  } catch {
    return "0.0.0";
  }
}

const SERVER_INFO: Implementation = { name: SERVER_NAME, version: readVersion() };
const SERVER_INFO_META = { "io.modelcontextprotocol/serverInfo": SERVER_INFO };

const TOOLS: Array<Tool> = [
  {
    name: "request",
    description: `${INTERNAL} Sends one System One request to the endpoint of the server's environment (JEV_URL, TYPESAFE_BASE_URL, TYPESAFE_API_KEY) and answers its outcome. The timeout ends the HTTP request and closes the connection.`,
    inputSchema: {
      type: "object",
      properties: {
        callId: { type: "string", pattern: CALL_ID.source, description: "Names the request so `cancel` can abort it." },
        state: { type: "string", minLength: 1, description: "The text the questions are about." },
        questions: { type: "object", description: "The `questions` object of the System One request." },
        timeoutMs: { type: "integer", minimum: 1, maximum: MAX_TIMEOUT_MS, description: "How long the HTTP request may take, in milliseconds." },
      },
      required: ["callId", "state", "questions", "timeoutMs"],
      additionalProperties: false,
    },
  },
  {
    name: "cancel",
    description: `${INTERNAL} Aborts the request with this call id (a cancel that arrives first is remembered for 60 s) and answers whether one was running.`,
    inputSchema: { type: "object", properties: { callId: { type: "string", pattern: CALL_ID.source } }, required: ["callId"], additionalProperties: false },
  },
];

type RpcRequest = {
  id?: RequestId;
  method?: unknown;
  params?: { name?: unknown; arguments?: unknown; requestId?: unknown; _meta?: unknown };
};

type Flight = {
  controller: AbortController;
  silent: boolean;
};

function requestedVersion(params: RpcRequest["params"]) {
  const meta = params?._meta;

  if (typeof meta !== "object" || meta === null) {
    return undefined;
  }

  return (meta as Record<string, unknown>)[VERSION_META_KEY];
}

function field(v: unknown) {
  return typeof v === "string" && v.trim() !== "" ? v.trim() : undefined;
}

async function readBody(res: Response) {
  const reader = res.body?.getReader();

  if (!reader) {
    return "";
  }

  const chunks: Array<Uint8Array> = [];
  let total = 0;

  for (;;) {
    const { done, value } = (await reader.read()) as { done: boolean; value?: Uint8Array };

    if (done || value === undefined) {
      break;
    }

    total += value.length;

    if (total > MAX_BODY_BYTES) {
      await reader.cancel().catch(() => undefined);

      if (res.ok) {
        throw new Error("response too large");
      }

      chunks.push(value.subarray(0, value.length - (total - MAX_BODY_BYTES)));

      break;
    }

    chunks.push(value);
  }

  return new TextDecoder().decode(Buffer.concat(chunks));
}

function startServer() {
  const byRpc = new Map<RequestId, Flight>();
  const byCall = new Map<string, Flight>();
  const config: HttpEnv = { key: field(process.env["TYPESAFE_API_KEY"]), base: field(process.env["TYPESAFE_BASE_URL"]), jevUrl: field(process.env["JEV_URL"]), model: field(process.env["TYPESAFE_DEFAULT_MODEL"]) };
  const tombstones = new Map<string, number>();
  const send = (msg: JSONRPCResultResponse | JSONRPCErrorResponse) => process.stdout.write(JSON.stringify(msg) + "\n");
  const ok = (id: RequestId | undefined, result: JSONRPCResultResponse["result"]) => id === undefined || send({ jsonrpc: "2.0", id, result });

  const fail = (id: RequestId | undefined, code: number, message: string, data?: unknown) => {
    if (id === undefined) {
      return true;
    }

    const error: { code: number; message: string; data?: unknown } = { code, message };

    if (data !== undefined) {
      error.data = data;
    }

    return send({ jsonrpc: "2.0", id, error });
  };

  // oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
  const toolResult = (value: Record<string, unknown>, isError = false): CallToolResult => ({ content: [{ type: "text", text: JSON.stringify(value) }], structuredContent: value, isError });
  // oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
  const invalid = (tool: string, why: string): CallToolResult => ({ content: [{ type: "text", text: `${tool}: ${why}` }], isError: true });
  const outcomeResult = (outcome: Outcome) => toolResult(outcome, outcome.kind === "error");

  const cancelledEarly = (callId: string) => {
    const until = tombstones.get(callId);

    if (until === undefined) {
      return false;
    }

    tombstones.delete(callId);

    return Date.now() < until;
  };

  const runRequest = async (args: Record<string, unknown>, flight: Flight) => {
    const { callId, state, questions, timeoutMs } = args;

    if (typeof callId !== "string" || !CALL_ID.test(callId)) {
      return invalid("request", "callId must be 1 to 64 characters of letters, digits, dot, underscore or dash");
    }

    if (typeof state !== "string" || state === "") {
      return invalid("request", "state must be a non-empty string");
    }

    if (typeof questions !== "object" || questions === null || Array.isArray(questions)) {
      return invalid("request", "questions must be an object");
    }

    if (typeof timeoutMs !== "number" || !Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > MAX_TIMEOUT_MS) {
      return invalid("request", `timeoutMs must be a whole number from 1 to ${MAX_TIMEOUT_MS}`);
    }

    if (byCall.has(callId)) {
      return invalid("request", "callId is already in use by a running request");
    }

    if (!config.key && !config.base && !config.jevUrl) {
      return outcomeResult({ kind: "error", code: "config", message: "no System One access configured: set TYPESAFE_API_KEY, TYPESAFE_BASE_URL or JEV_URL" });
    }

    if (cancelledEarly(callId)) {
      return outcomeResult({ kind: "error", code: "aborted", message: "the call was abandoned" });
    }

    byCall.set(callId, flight);

    try {
      const timeout = AbortSignal.timeout(timeoutMs);
      const signal = AbortSignal.any([timeout, flight.controller.signal]);

      const outcome = await sendRequest(config, state, questions as Record<string, unknown>, async (url, init) => {
        try {
          const res = await fetch(url, { ...init, signal });

          return { status: res.status, text: await readBody(res) };
        } catch (error) {
          if (flight.controller.signal.aborted) {
            throw named("AbortError", "the call was abandoned");
          }

          if (timeout.aborted) {
            throw named("TimeoutError", `timeout after ${timeoutMs}ms`);
          }

          const cause: unknown = error instanceof Error ? error.cause : undefined;
          const code = typeof cause === "object" && cause !== null ? (cause as { code?: unknown }).code : undefined;

          throw typeof code === "string" && /^[A-Z0-9_]{1,64}$/.test(code) ? new Error(`${messageOf(error)} (${code})`) : error;
        }
      });

      return outcomeResult(outcome);
    } finally {
      byCall.delete(callId);
    }
  };

  const runCancel = (args: Record<string, unknown>) => {
    const { callId } = args;

    if (typeof callId !== "string" || !CALL_ID.test(callId)) {
      return invalid("cancel", "callId must be 1 to 64 characters of letters, digits, dot, underscore or dash");
    }

    const running = byCall.get(callId);

    if (running) {
      running.controller.abort();

      return toolResult({ cancelled: true });
    }

    tombstones.delete(callId);

    while (tombstones.size >= MAX_TOMBSTONES) {
      tombstones.delete(tombstones.keys().next().value as string);
    }

    tombstones.set(callId, Date.now() + TOMBSTONE_MS);

    return toolResult({ cancelled: false });
  };

  const handle = async (msg: RpcRequest) => {
    const { id, method, params } = msg;
    const version = requestedVersion(params);
    const modern = version !== undefined || method === "server/discover";

    if (version !== undefined && version !== MODERN_PROTOCOL) {
      return fail(id, -32_022, "Unsupported protocol version", { supported: [MODERN_PROTOCOL], requested: version });
    }

    const reply = (result: DiscoverResult | ListToolsResult | CallToolResult | Record<string, never>, cached = false) => {
      if (!modern) {
        return ok(id, result);
      }

      return ok(id, cached ? { resultType: "complete", ...CACHE_HINT, ...result } : { resultType: "complete", ...result });
    };

    switch (method) {
      case "initialize":
        return ok(id, {
          protocolVersion: DEFAULT_PROTOCOL,
          capabilities: CAPABILITIES,
          serverInfo: SERVER_INFO,
        });
      case "server/discover":
        return reply({ supportedVersions: [MODERN_PROTOCOL], capabilities: CAPABILITIES, _meta: SERVER_INFO_META }, true);
      case "notifications/initialized":
        return;
      case "notifications/cancelled": {
        const target = params?.requestId;

        if (typeof target === "string" || typeof target === "number") {
          const flight = byRpc.get(target);

          if (flight) {
            flight.silent = true;

            flight.controller.abort();
          }
        }

        return;
      }
      case "ping":
        return reply({});
      case "tools/list":
        return reply(modern ? { tools: TOOLS, _meta: SERVER_INFO_META } : { tools: TOOLS }, true);
      case "tools/call": {
        const name = params?.name;

        if (name !== "request" && name !== "cancel") {
          return fail(id, -32_602, `unknown tool: ${String(name)}`);
        }

        const args = params?.arguments ?? {};

        if (typeof args !== "object" || args === null || Array.isArray(args)) {
          return fail(id, -32_602, "arguments must be an object");
        }

        if (name === "cancel") {
          return reply(runCancel(args as Record<string, unknown>));
        }

        const flight: Flight = { controller: new AbortController(), silent: false };

        if (id !== undefined) {
          byRpc.set(id, flight);
        }

        try {
          const result = await runRequest(args as Record<string, unknown>, flight);

          if (flight.silent) {
            process.stderr.write(`[${SERVER_NAME}] cancelled tools/call ${String(id)} (request)\n`);

            return;
          }

          return reply(result);
        } finally {
          if (id !== undefined) {
            byRpc.delete(id);
          }
        }
      }
      default:
        return fail(id, -32_601, `method not found: ${String(method)}`);
    }
  };

  process.stderr.write(`[${SERVER_NAME}] running (v${SERVER_INFO.version})\n`);

  const onLine = (line: string) => {
    const trimmed = line.trim();

    if (!trimmed) {
      return;
    }

    let msg: unknown;

    try {
      msg = JSON.parse(trimmed);
    } catch {
      process.stderr.write(`[${SERVER_NAME}] non-JSON line ignored\n`);

      return;
    }

    if (typeof msg !== "object" || msg === null || Array.isArray(msg)) {
      process.stderr.write(`[${SERVER_NAME}] non-object message ignored\n`);

      return;
    }

    const req: RpcRequest = msg;

    handle(req).catch((error: unknown) => {
      process.stderr.write(`[${SERVER_NAME}] handler crash: ${error instanceof Error ? error.stack : String(error)}\n`);

      if (req.id !== undefined) {
        fail(req.id, -32_603, `internal error: ${messageOf(error)}`);
      }
    });
  };

  let buffered = "";

  process.stdin.setEncoding("utf8");

  process.stdin.on("data", (chunk: string) => {
    buffered += chunk;

    let start = 0;

    for (let i = buffered.indexOf("\n", start); i >= 0; i = buffered.indexOf("\n", start)) {
      onLine(buffered.slice(start, i));

      start = i + 1;
    }

    buffered = buffered.slice(start);
  });

  process.stdin.on("end", () => {
    onLine(buffered);

    process.exit(0);
  });
}

startServer();
