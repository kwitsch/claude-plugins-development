import type { CallToolResult, DiscoverResult, Implementation, JSONRPCErrorResponse, JSONRPCRequest, JSONRPCResultResponse, ListToolsResult, ServerCapabilities, Tool } from "@modelcontextprotocol/server";
import { readFileSync } from "node:fs";
import process from "node:process";
import { URL } from "node:url";

const DEFAULT_PROTOCOL = "2025-11-25";
const MODERN_PROTOCOL = "2026-07-28";
const VERSION_META_KEY = "io.modelcontextprotocol/protocolVersion";
const CACHE_HINT = { ttlMs: 3_600_000, cacheScope: "public" };
const ANY_OBJECT: Tool["inputSchema"] = { type: "object", additionalProperties: true };
const CAPABILITIES: ServerCapabilities = { tools: {} };
const HOOK_ONLY_META: Tool["_meta"] = { ui: { visibility: ["app"] } };
const MODEL_META: Tool["_meta"] = { ui: { visibility: ["model", "app"] } };

type RequestId = JSONRPCRequest["id"];

/**
 * One MCP tool: its `tools/list` description plus the hook handler behind `tools/call`.
 *
 * @typeParam A - The handler's input object, typed by the caller's own table; the loop passes the client's arguments
 * object as it is (the trust boundary is the handler).
 * @typeParam R - The handler's result object.
 */
export type ToolDef<A = never, R = object> = {
  /** Human-readable purpose shown in `tools/list`. */
  description: string;
  /** Lets the model call the tool (`_meta.ui.visibility` `["model", "app"]`); a tool a mod reaches through `$.mcp.call` needs it. Default: hook-only. */
  modelVisible?: true;
  /** Input schema shown in `tools/list`; default: any object. Not enforced by the loop: the handler validates. */
  inputSchema?: Tool["inputSchema"];
  /** Hook handler; its result becomes the tool call's `structuredContent`. `signal` aborts when the client cancels the call. */
  handler: (args: A, signal: AbortSignal) => R | Promise<R>;
};

/** What {@link serveMcp} needs to serve one server. */
export type ServeOptions = {
  /** Server name reported on `initialize`; keep aligned with the `.mcp.json` key. */
  name: string;
  /** Server version reported on `initialize` and `server/discover`. */
  version: string;
  /** Every tool, by name. */
  tools: Record<string, ToolDef>;
  /** Called once when stdin closes, before the process exits (kill children, flush). */
  onClose?: () => void;
};

type RpcRequest = {
  id?: RequestId;
  method?: unknown;
  params?: { protocolVersion?: unknown; name?: unknown; arguments?: unknown; requestId?: unknown; _meta?: unknown };
};

/**
 * Reads the plugin version from the generated manifest next to the server's folder.
 *
 * @param from - The `import.meta.url` of the server module (`plugin/mcp/server.mjs`): the manifest is `../.claude-plugin/plugin.json` from it.
 * @returns The manifest `version`, or `0.0.0` when the manifest is missing or unreadable.
 */
export function readManifestVersion(from: string) {
  try {
    const manifest: unknown = JSON.parse(readFileSync(new URL("../.claude-plugin/plugin.json", from), "utf8"));

    return typeof manifest === "object" && manifest !== null && "version" in manifest && typeof manifest.version === "string" ? manifest.version : "0.0.0";
  } catch {
    return "0.0.0";
  }
}

function requestedVersion(params: RpcRequest["params"]) {
  const meta = params?._meta;

  if (typeof meta !== "object" || meta === null) {
    return undefined;
  }

  return VERSION_META_KEY in meta ? meta[VERSION_META_KEY] : undefined;
}

const errMsg = (e: unknown) => e instanceof Error ? e.message : String(e);

interface JsonRpcError {
  code: number;
  message: string;
  data?: unknown;
}

const send = (msg: JSONRPCResultResponse | JSONRPCErrorResponse) => process.stdout.write(JSON.stringify(msg) + "\n");

/**
 * Serves MCP over stdio until stdin closes, then runs `onClose` and exits.
 *
 * @param opts - The server's name, version, tools and close hook.
 */
export function serveMcp(opts: ServeOptions) {
  const { name: SERVER_NAME, tools: TOOLS } = opts;
  const SERVER_INFO: Implementation = { name: SERVER_NAME, version: opts.version };
  const SERVER_INFO_META = { "io.modelcontextprotocol/serverInfo": SERVER_INFO };
  const inflight = new Map<RequestId, AbortController>();
  const ok = (id: RequestId | undefined, result: JSONRPCResultResponse["result"]) => id === undefined || send({ jsonrpc: "2.0", id, result });

  const fail = (id: RequestId | undefined, code: number, message: string, data?: unknown) => {
    if (id === undefined) {
      return true;
    }

    const error: JsonRpcError = { code, message };

    if (data !== undefined) {
      error.data = data;
    }

    return send({ jsonrpc: "2.0", id, error });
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
        return ok(id, { protocolVersion: DEFAULT_PROTOCOL, capabilities: CAPABILITIES, serverInfo: SERVER_INFO });
      case "server/discover":
        return reply({ supportedVersions: [MODERN_PROTOCOL], capabilities: CAPABILITIES, _meta: SERVER_INFO_META }, true);
      case "notifications/initialized":
        return;
      case "notifications/cancelled": {
        const target = params?.requestId;

        if (typeof target === "string" || typeof target === "number") {
          inflight.get(target)?.abort();
        }

        return;
      }
      case "ping":
        return reply({});
      case "tools/list": {
        const list = { tools: Object.entries(TOOLS).map(([toolName, t]) => ({ name: toolName, description: t.description, inputSchema: t.inputSchema ?? ANY_OBJECT, _meta: t.modelVisible ? MODEL_META : HOOK_ONLY_META })) };

        return reply(modern ? { ...list, _meta: SERVER_INFO_META } : list, true);
      }
      case "tools/call": {
        const toolName = params?.name;

        if (typeof toolName !== "string" || !Object.hasOwn(TOOLS, toolName)) {
          return fail(id, -32_602, `unknown tool: ${String(toolName)}`);
        }

        const args = params?.arguments ?? {};

        if (typeof args !== "object" || args === null || Array.isArray(args)) {
          return fail(id, -32_602, "arguments must be an object");
        }

        const call = new AbortController();

        if (id !== undefined) {
          inflight.set(id, call);
        }

        let result: object | undefined;

        try {
          result = await Promise.race([
            // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- tools are stored as ToolDef<never>; the handler validates its own input
            TOOLS[toolName].handler(args as never, call.signal),
            new Promise<undefined>((resolve) => {
              call.signal.addEventListener("abort", () => resolve(undefined), { once: true });
            }),
          ]);
        } catch (error) {
          if (!call.signal.aborted) {
            return fail(id, -32_603, `tool error: ${errMsg(error)}`);
          }
        } finally {
          if (id !== undefined) {
            inflight.delete(id);
          }
        }

        if (call.signal.aborted || result === undefined) {
          process.stderr.write(`[${SERVER_NAME}] cancelled tools/call ${String(id)} (${toolName})\n`);

          return;
        }

        return reply({ content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result });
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
        fail(req.id, -32_603, `internal error: ${errMsg(error)}`);
      }
    });
  };

  let parts: Array<string> = [];

  process.stdin.setEncoding("utf8");

  process.stdin.on("data", (chunk: string) => {
    let rest = chunk;

    for (let i = rest.indexOf("\n"); i >= 0; i = rest.indexOf("\n")) {
      const line = parts.join("") + rest.slice(0, i);

      parts = [];

      rest = rest.slice(i + 1);

      onLine(line.endsWith("\r") ? line.slice(0, -1) : line);
    }

    if (rest) {
      parts.push(rest);
    }
  });

  process.stdin.on("end", () => {
    const tail = parts.join("");

    parts = [];

    if (tail) {
      onLine(tail);
    }

    opts.onClose?.();

    process.exit(0);
  });
}
