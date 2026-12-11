import type { CallToolResult, DiscoverResult, Implementation, JSONRPCErrorResponse, JSONRPCRequest, JSONRPCResultResponse, ListToolsResult, ServerCapabilities, Tool } from "@modelcontextprotocol/server";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";
import { URL } from "node:url";
import { isRecord, messageOf } from "../shared/basics.js";
import { answerRequest } from "./answer.js";
import type { Deps, SignalFetch } from "./deps.js";
import { generateClaude, stopHaiku } from "./haiku.js";
import { newKnowledge } from "./size/knowledge.js";
import type { Knowledge } from "./size/knowledge.js";
import { SPEC } from "./tools.js";
import { TOOL } from "./types.js";
import type { HttpEnv, ToolResult } from "./types.js";
import { debug, MAX_BODY_BYTES } from "./util.js";

const SERVER_NAME = "jev-api";
const DEFAULT_PROTOCOL = "2025-11-25";
const MODERN_PROTOCOL = "2026-07-28";
const VERSION_META_KEY = "io.modelcontextprotocol/protocolVersion";
const CACHE_HINT = { ttlMs: 3_600_000, cacheScope: "public" };
const CAPABILITIES: ServerCapabilities = { tools: {} };

type RequestId = JSONRPCRequest["id"];

function readVersion() {
  try {
    const manifest: unknown = JSON.parse(readFileSync(new URL("../.claude-plugin/plugin.json", import.meta.url), "utf8"));

    return isRecord(manifest) && typeof manifest["version"] === "string" ? manifest["version"] : "0.0.0";
  } catch {
    return "0.0.0";
  }
}

const SERVER_INFO: Implementation = { name: SERVER_NAME, version: readVersion() };
const SERVER_INFO_META = { "io.modelcontextprotocol/serverInfo": SERVER_INFO };

/** The server's one tool, `request` (full name `mcp__plugin_jev-api_jev__request`), visible to the model. */
export const TOOLS: Array<Tool> = [SPEC];

type RpcRequest = {
  jsonrpc?: unknown;
  id?: RequestId;
  method?: unknown;
  params?: { name?: unknown; arguments?: unknown; requestId?: unknown; _meta?: unknown };
};

/** Where the server writes its JSON-RPC answers: stdout in the real server, an array in tests. */
type Send = (msg: JSONRPCResultResponse | JSONRPCErrorResponse) => void;

type Flight = {
  controller: AbortController;
  silent: boolean;
};

interface RpcError {
  code: number;
  message: string;
  data?: unknown;
}

function requestedVersion(params: RpcRequest["params"]) {
  const meta = params?._meta;

  if (!isRecord(meta)) {
    return undefined;
  }

  return meta[VERSION_META_KEY];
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
      await reader.cancel().catch((error: unknown) => debug(`could not cancel an oversized body: ${messageOf(error)}`));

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

/** The real HTTP call: the signal reaches `fetch` and the body read, so a deadline or a cancel closes the connection mid-body too. */
export const realFetch: SignalFetch = async (url, init, signal) => {
  const res = await fetch(url, { ...init, signal });

  return { status: res.status, text: await readBody(res) };
};

/**
 * The server's configuration, from its own environment (read once at start); the caller never sends any.
 *
 * @param env - The environment.
 * @returns The four values, trimmed, undefined when unset or blank.
 */
export function readConfig(env: Record<string, string | undefined>) {
  return { key: field(env["TYPESAFE_API_KEY"]), base: field(env["TYPESAFE_BASE_URL"]), jevUrl: field(env["JEV_URL"]), model: field(env["TYPESAFE_DEFAULT_MODEL"]) } satisfies HttpEnv;
}

/**
 * The learned-density file in the plugin's data directory.
 *
 * @param dataDir - `CLAUDE_PLUGIN_DATA`.
 * @returns `<dir>/density.json`, or undefined when the variable is unset or blank.
 */
export function densityFileOf(dataDir: string | undefined) {
  const dir = dataDir?.trim();

  return dir ? join(dir, "density.json") : undefined;
}

function toCallResult(r: ToolResult) {
  if (typeof r.deny === "string") {
    return { content: [{ type: "text", text: r.deny }], isError: true } satisfies CallToolResult;
  }

  if (typeof r.result === "string") {
    return { content: [{ type: "text", text: r.result }] } satisfies CallToolResult;
  }

  return { content: [{ type: "text", text: `${TOOL}: no result` }], isError: true } satisfies CallToolResult;
}

/**
 * The JSON-RPC side of the server: one handler per method, the era only changes the envelope.
 *
 * @param config - The server's env values.
 * @param know - What the process learned about the size limits.
 * @param deps - The injected I/O.
 * @param send - Writes one answer.
 * @returns `handle` for one parsed message and `onLine` for one raw stdin line.
 */
export function createServer(config: HttpEnv, know: Knowledge, deps: Deps, send: Send) {
  const byRpc = new Map<RequestId, Flight>();

  const ok = (id: RequestId | undefined, result: JSONRPCResultResponse["result"]) => {
    if (id !== undefined) {
      send({ jsonrpc: "2.0", id, result });
    }
  };

  const failRpc = (id: RequestId | undefined, code: number, message: string, data?: unknown) => {
    if (id === undefined) {
      return;
    }

    const error: RpcError = { code, message };

    if (data !== undefined) {
      error.data = data;
    }

    send({ jsonrpc: "2.0", id, error });
  };

  const handle = async (msg: RpcRequest) => {
    const { id, method, params } = msg;
    const version = requestedVersion(params);
    const modern = version !== undefined || method === "server/discover";

    if (version !== undefined && version !== MODERN_PROTOCOL) {
      return failRpc(id, -32_022, "Unsupported protocol version", { supported: [MODERN_PROTOCOL], requested: version });
    }

    const reply = (result: DiscoverResult | ListToolsResult | CallToolResult | Record<string, never>, cached = false) => {
      if (!modern) {
        return ok(id, result);
      }

      return ok(id, cached ? { resultType: "complete", ...CACHE_HINT, ...result } : { resultType: "complete", ...result });
    };

    switch (method) {
      case "initialize":
        return ok(id, { protocolVersion: DEFAULT_PROTOCOL, capabilities: CAPABILITIES, serverInfo: SERVER_INFO });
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

        if (name !== TOOL) {
          return failRpc(id, -32_602, `unknown tool: ${String(name)}`);
        }

        const args = params?.arguments ?? {};

        if (!isRecord(args)) {
          return failRpc(id, -32_602, "arguments must be an object");
        }

        const flight: Flight = { controller: new AbortController(), silent: false };

        if (id !== undefined) {
          byRpc.set(id, flight);
        }

        try {
          const result = toCallResult(await answerRequest(args, config, know, deps, flight.controller.signal));

          if (flight.silent) {
            process.stderr.write(`[${SERVER_NAME}] cancelled tools/call ${String(id)} (${TOOL})\n`);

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
        return failRpc(id, -32_601, `method not found: ${String(method)}`);
    }
  };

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
        failRpc(req.id, -32_603, `internal error: ${messageOf(error)}`);
      }
    });
  };

  return { handle, onLine };
}

/** Starts the stdio server: config read once, one knowledge per process, stdin split at `\n` only (never `readline`). Never exits for a missing configuration. */
export function startServer() {
  const deps: Deps = { fetch: realFetch, runHaiku: generateClaude, now: () => Date.now(), densityFile: densityFileOf(process.env["CLAUDE_PLUGIN_DATA"]) };

  const { onLine } = createServer(readConfig(process.env), newKnowledge(), deps, (msg) => {
    process.stdout.write(JSON.stringify(msg) + "\n");
  });

  process.stderr.write(`[${SERVER_NAME}] running (v${SERVER_INFO.version})\n`);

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

  for (const sig of ["SIGINT", "SIGTERM"] as const) {
    process.once(sig, () => {
      stopHaiku();

      process.exit(0);
    });
  }

  process.stdin.on("end", () => {
    onLine(buffered);

    process.exit(0);
  });
}
