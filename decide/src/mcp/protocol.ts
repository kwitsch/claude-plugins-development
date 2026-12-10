// oxlint-disable landmines/max-exports-per-module -- the protocol contract: the version, the handler, the version reader and the stdio loop, which the server entry and the tests import from this one module
import type { GetSkillResult, ListSkillsResult, SkillsCapability } from "@modelcontextprotocol/server/ext/skills";
import { readFileSync } from "node:fs";
import process from "node:process";
import { URL } from "node:url";
import { loadCatalog } from "./skills.ts";
import type { Catalog } from "./skills.ts";

// oxlint-disable-next-line quality/no-unsafe-dictionary-type -- JSON-RPC params and results carry open keys by design
type Json = Record<string, unknown>;

/** The one protocol version this server speaks (no 2025-11-25 `initialize`: see decide/CLAUDE.md). */
export const PROTOCOL = "2026-07-28";

/** Where a 2026-07-28 request names its protocol version, in `params._meta`. */
export const VERSION_META_KEY = "io.modelcontextprotocol/protocolVersion";

/** The cache hint every result carries. */
export const CACHE = { ttlMs: 3_600_000, cacheScope: "public" } as const;

const SKILLS_CAPABILITY: SkillsCapability = {};

/** The server's capabilities: resources (for `resources/read`) and the MCP Skills extension. */
export const CAPABILITIES = { resources: {}, extensions: { "io.modelcontextprotocol/skills": SKILLS_CAPABILITY } };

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

function isRecord(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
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

/**
 * Answers one JSON-RPC message (pure). `initialize` and a present `_meta` protocol version other than `PROTOCOL`
 * answer -32022; a request without a version is served.
 *
 * @param msg - The parsed message.
 * @param catalog - The served skills.
 * @param info - The server's name and version.
 * @returns The JSON-RPC answer, or undefined for a notification.
 */
export function handle(msg: RpcRequest, catalog: Catalog, info: ServerInfo) {
  const { id, method } = msg;

  if (typeof id !== "string" && typeof id !== "number") {
    return undefined;
  }

  const params = isRecord(msg.params) ? msg.params : {};

  if (method === "initialize") {
    return unsupported(id, params["protocolVersion"]);
  }

  const meta = params["_meta"];
  const requested = isRecord(meta) ? meta[VERSION_META_KEY] : undefined;

  if (requested !== undefined && requested !== PROTOCOL) {
    return unsupported(id, requested);
  }

  const uri = params["uri"];

  switch (method) {
    case "ping":
      return complete(id, {});
    case "server/discover":
      return complete(id, { supportedVersions: [PROTOCOL], capabilities: CAPABILITIES, _meta: { "io.modelcontextprotocol/serverInfo": info } });
    case "skills/list": {
      const list: ListSkillsResult = { ...CACHE, skills: catalog.skills };

      return complete(id, list);
    }
    case "skills/get": {
      const skill = catalog.skills.find((s) => s.uri === uri);

      if (skill === undefined) {
        return failure(id, -32_602, "Unknown skill");
      }

      const got: GetSkillResult = { ...CACHE, skill };

      return complete(id, got);
    }
    case "resources/read": {
      const text = typeof uri === "string" ? catalog.files.get(uri) : undefined;

      if (text === undefined) {
        return failure(id, -32_002, "Resource not found");
      }

      return complete(id, { contents: [{ uri, mimeType: "text/markdown", text }] });
    }
    case "resources/list":
      return complete(id, { resources: [] });
    case "resources/templates/list":
      return complete(id, { resourceTemplates: [] });
    default:
      return failure(id, -32_601, "Method not found");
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
 * Starts the stdio server: the catalog read once, newline-delimited JSON on stdin split at `\n` only, JSON-RPC only on
 * stdout; a line that is not JSON answers -32700 with id null; stdin end exits 0.
 *
 * @param opts - The server's name, version and skills folder.
 */
export function serve(opts: ServerInfo & { skillsRoot: string }) {
  const catalog = loadCatalog(opts.skillsRoot);
  const info: ServerInfo = { name: opts.name, version: opts.version };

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

    const answer = handle(msg, catalog, info);

    if (answer !== undefined) {
      write(answer);
    }
  };

  process.stderr.write(`[${info.name}] running (v${info.version}, ${catalog.skills.length} skills)\n`);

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
