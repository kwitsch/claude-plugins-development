// oxlint-disable landmines/max-exports-per-module -- the protocol contract: the version, the handler, the version reader and the stdio loop, which the server entry and the tests import from this one module
import type { CallToolResult, Tool } from "@modelcontextprotocol/server";
import type { GetSkillResult, ListSkillsResult, SkillsCapability } from "@modelcontextprotocol/server/ext/skills";
import { readFileSync } from "node:fs";
import process from "node:process";
import { URL } from "node:url";
import { MODE_TOOL, SKILL_MODES } from "../hooks/skill-mode.ts";
import type { SkillMode } from "../hooks/skill-mode.ts";
import { loadVariants, SERVED_URI } from "./skills.ts";
import type { Variants } from "./skills.ts";

// oxlint-disable-next-line quality/no-unsafe-dictionary-type -- JSON-RPC params and results carry open keys by design
type Json = Record<string, unknown>;

/** The one protocol version this server speaks (no 2025-11-25 `initialize`: see decide/CLAUDE.md). */
export const PROTOCOL = "2026-07-28";

/** Where a 2026-07-28 request names its protocol version, in `params._meta`. */
export const VERSION_META_KEY = "io.modelcontextprotocol/protocolVersion";

/** Where a notification on a `subscriptions/listen` stream names that stream: the listen request's id, verbatim. */
export const SUBSCRIPTION_META_KEY = "io.modelcontextprotocol/subscriptionId";

/** The cache hint of every result that does not depend on the mode. */
export const CACHE = { ttlMs: 3_600_000, cacheScope: "public" } as const;

/** The cache hint of the mode-dependent results (`skills/list`, `skills/get`, `resources/read`): not kept, not shared. */
export const LIVE = { ttlMs: 0, cacheScope: "private" } as const;

/** The list-changed notification of the skills catalog (the SDK's Skills extension sends this one on a catalog change). */
export const LIST_CHANGED = "notifications/resources/list_changed";

const SKILLS_CAPABILITY: SkillsCapability = {};

/** The server's capabilities: the mode tool, resources with list-changed notifications, and the MCP Skills extension. */
export const CAPABILITIES = { tools: {}, resources: { listChanged: true }, extensions: { "io.modelcontextprotocol/skills": SKILLS_CAPABILITY } };

/** The mode tool as `tools/list` lists it; model-visible, as a tool a mod reaches through `$.mcp.call` must be. */
export const MODE_TOOL_SPEC: Tool = {
  name: MODE_TOOL,
  description: "Internal to the decide plugin: its mod reports the session's decide mode here, and the server serves the matching resolve-questions skill. Changes no setting; not for direct use.",
  inputSchema: {
    type: "object",
    properties: { mode: { type: "string", enum: [...SKILL_MODES], description: "interactive or headless." } },
    required: ["mode"],
    additionalProperties: false,
  },
  _meta: { ui: { visibility: ["model", "app"] } },
};

/** A JSON-RPC message as it arrives: every field checked before use. */
export type RpcRequest = {
  jsonrpc?: unknown;
  id?: unknown;
  method?: unknown;
  params?: unknown;
};

/** The server's name and version, as `server/discover` reports them. */
export type ServerInfo = {
  name: string;
  version: string;
};

type RequestId = string | number;

/**
 * What one connection holds: the mode the mod reported last (`interactive` until the first report) and the open
 * `subscriptions/listen` streams, each with whether it asked for `LIST_CHANGED`.
 */
export type Session = {
  mode: SkillMode;
  listens: Map<RequestId, boolean>;
};

function isRecord(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isMode(value: unknown): value is SkillMode {
  return SKILL_MODES.some((m) => m === value);
}

function failure(id: RequestId | null, code: number, message: string, data?: unknown) {
  return { jsonrpc: "2.0", id, error: data === undefined ? { code, message } : { code, message, data } };
}

function write(msg: Json) {
  process.stdout.write(`${JSON.stringify(msg)}\n`);
}

function complete(id: RequestId, result: Json) {
  return { jsonrpc: "2.0", id, result: { resultType: "complete", ...CACHE, ...result } };
}

function unsupported(id: RequestId, requested: unknown) {
  return failure(id, -32_022, "Unsupported protocol version", { supported: [PROTOCOL], requested });
}

function onStream(subscription: RequestId, method: string, params: Json = {}) {
  return { jsonrpc: "2.0", method, params: { ...params, _meta: { [SUBSCRIPTION_META_KEY]: subscription } } };
}

function toolText(id: RequestId, text: string, isError: boolean, structured?: Json) {
  const result: CallToolResult = structured === undefined ? { content: [{ type: "text", text }], isError } : { content: [{ type: "text", text }], structuredContent: structured, isError };

  // WARNING: no cache hint on a tool call: each mode report must reach the server.
  return { jsonrpc: "2.0", id, result: { resultType: "complete", ...result } };
}

function callTool(id: RequestId, params: Json, session: Session) {
  if (params["name"] !== MODE_TOOL) {
    return [failure(id, -32_602, "Unknown tool")];
  }

  const args = params["arguments"];
  const mode = isRecord(args) ? args["mode"] : undefined;

  if (!isMode(mode)) {
    return [toolText(id, `${MODE_TOOL}: mode must be one of ${SKILL_MODES.join(", ")}`, true)];
  }

  const changed = session.mode !== mode;

  session.mode = mode;

  const out: Array<Json> = [toolText(id, `mode: ${mode}`, false, { mode })];

  // WARNING: only on a real change, and after the call's answer: a client refetches the catalog on each notification.
  if (changed) {
    for (const [subscription, wantsList] of session.listens) {
      if (wantsList) {
        out.push(onStream(subscription, LIST_CHANGED));
      }
    }
  }

  return out;
}

function listen(id: RequestId, params: Json, session: Session) {
  const filter = params["notifications"];

  if (!isRecord(filter)) {
    return [failure(id, -32_602, "Invalid params: 'notifications' is required and must be a valid SubscriptionFilter")];
  }

  const wantsList = filter["resourcesListChanged"] === true;

  session.listens.set(id, wantsList);

  // WARNING: an open stream gets no result, only this acknowledgement: a result would close it.
  return [onStream(id, "notifications/subscriptions/acknowledged", { notifications: wantsList ? { resourcesListChanged: true } : {} })];
}

/**
 * Answers one JSON-RPC message. Pure but for `session`, which a mode report and a listen stream change. `initialize`
 * and a present `_meta` protocol version other than `PROTOCOL` answer -32022; a request without a version is served.
 *
 * @param msg - The parsed message.
 * @param variants - The served question skill per mode.
 * @param info - The server's name and version.
 * @param session - The connection's mode and listen streams.
 * @returns The messages to write, in order: the answer and any notifications; none for a notification.
 */
export function handle(msg: RpcRequest, variants: Variants, info: ServerInfo, session: Session) {
  const { id, method } = msg;
  const params = isRecord(msg.params) ? msg.params : {};

  if (typeof id !== "string" && typeof id !== "number") {
    const cancelled = params["requestId"];

    if (method === "notifications/cancelled" && (typeof cancelled === "string" || typeof cancelled === "number")) {
      session.listens.delete(cancelled);
    }

    return [];
  }

  if (method === "initialize") {
    return [unsupported(id, params["protocolVersion"])];
  }

  const meta = params["_meta"];
  const requested = isRecord(meta) ? meta[VERSION_META_KEY] : undefined;

  if (requested !== undefined && requested !== PROTOCOL) {
    return [unsupported(id, requested)];
  }

  const served = variants[session.mode];
  const uri = params["uri"];

  switch (method) {
    case "ping":
      return [complete(id, {})];
    case "server/discover":
      return [complete(id, { supportedVersions: [PROTOCOL], capabilities: CAPABILITIES, _meta: { "io.modelcontextprotocol/serverInfo": info } })];
    case "subscriptions/listen":
      return listen(id, params, session);
    case "tools/list":
      return [complete(id, { tools: [MODE_TOOL_SPEC] })];
    case "tools/call":
      return callTool(id, params, session);
    case "skills/list": {
      const list: ListSkillsResult = { ...LIVE, skills: served === undefined ? [] : [served.skill] };

      return [complete(id, list)];
    }
    case "skills/get": {
      if (served === undefined || uri !== SERVED_URI) {
        return [failure(id, -32_602, "Unknown skill")];
      }

      const got: GetSkillResult = { ...LIVE, skill: served.skill };

      return [complete(id, got)];
    }
    case "resources/read": {
      if (served === undefined || uri !== SERVED_URI) {
        return [failure(id, -32_002, "Resource not found")];
      }

      return [complete(id, { ...LIVE, contents: [{ uri, mimeType: "text/markdown", text: served.text }] })];
    }
    case "resources/list":
      return [complete(id, { resources: [] })];
    case "resources/templates/list":
      return [complete(id, { resourceTemplates: [] })];
    default:
      return [failure(id, -32_601, "Method not found")];
  }
}

/**
 * The plugin's version from `../.claude-plugin/plugin.json` beside the built server.
 *
 * @param from - The server module's URL (`import.meta.url`).
 * @returns The version, or "0.0.0" when it cannot be read.
 */
export function readVersion(from: string) {
  try {
    const manifest: unknown = JSON.parse(readFileSync(new URL("../.claude-plugin/plugin.json", from), "utf8"));

    return isRecord(manifest) && typeof manifest["version"] === "string" ? manifest["version"] : "0.0.0";
  } catch {
    return "0.0.0";
  }
}

/**
 * Starts the stdio server: both variants read once, the mode `interactive` until the mod reports one,
 * newline-delimited JSON on stdin split at `\n` only, JSON-RPC only on stdout; a line that is not JSON answers -32700
 * with id null; stdin end exits 0.
 *
 * @param opts - The server's name, version and skills folder.
 */
export function serve(opts: ServerInfo & { skillsRoot: string }) {
  const variants = loadVariants(opts.skillsRoot);
  const info: ServerInfo = { name: opts.name, version: opts.version };
  const session: Session = { mode: "interactive", listens: new Map() };

  const onLine = (line: string) => {
    const trimmed = line.trim();

    if (trimmed === "") {
      return;
    }

    let msg: unknown;

    try {
      msg = JSON.parse(trimmed);
    } catch {
      write(failure(null, -32_700, "Parse error"));

      return;
    }

    if (!isRecord(msg)) {
      process.stderr.write(`[${info.name}] non-object message ignored\n`);

      return;
    }

    for (const out of handle(msg, variants, info, session)) {
      write(out);
    }
  };

  process.stderr.write(`[${info.name}] running (v${info.version}, variants: ${Object.keys(variants).join(", ") || "none"})\n`);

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
