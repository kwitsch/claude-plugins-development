import type { CallToolResult } from "@modelcontextprotocol/server";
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
import { McpServer, serveStdio } from "./vendor.js";

const SERVER_NAME = "jev-api";

function readVersion() {
  try {
    const manifest: unknown = JSON.parse(readFileSync(new URL("../.claude-plugin/plugin.json", import.meta.url), "utf8"));

    return isRecord(manifest) && typeof manifest["version"] === "string" ? manifest["version"] : "0.0.0";
  } catch {
    return "0.0.0";
  }
}

const SERVER_VERSION = readVersion();

// WARNING: the arguments pass untouched; answerRequest validates them and the advertised JSON schema is the tool's own
const REQUEST_SCHEMA = {
  "~standard": {
    version: 1,
    vendor: SERVER_NAME,
    validate: (value: unknown) => ({ value }),
    jsonSchema: { input: () => ({ ...SPEC.inputSchema }), output: () => ({ ...SPEC.inputSchema }) },
  },
} as const;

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
 * The MCP server: one tool, `request`; the SDK owns the protocol (2026-07-28 only), the cancel signal and the answer envelope.
 *
 * @param config - The server's env values.
 * @param know - What the process learned about the size limits.
 * @param deps - The injected I/O.
 * @returns The server, ready for `serveStdio` or a transport.
 */
export function createMcpServer(config: HttpEnv, know: Knowledge, deps: Deps) {
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION }, { capabilities: { tools: {} } });

  server.registerTool(TOOL, { description: SPEC.description, inputSchema: REQUEST_SCHEMA }, async (args: unknown, ctx) => {
    if (!isRecord(args)) {
      return toCallResult({ deny: `${TOOL}: arguments must be an object` });
    }

    return toCallResult(await answerRequest(args, config, know, deps, ctx.mcpReq.signal));
  });

  return server;
}

/** Starts the stdio server through the official SDK: config read once, one knowledge per process, a 2025-era opening is refused. Never exits for a missing configuration. */
export function startServer() {
  const deps: Deps = { fetch: realFetch, runHaiku: generateClaude, now: () => Date.now(), densityFile: densityFileOf(process.env["CLAUDE_PLUGIN_DATA"]) };
  const config = readConfig(process.env);
  const know = newKnowledge();

  serveStdio(() => createMcpServer(config, know, deps), {
    legacy: "reject",
    onerror: (error) => process.stderr.write(`[${SERVER_NAME}] ${messageOf(error)}\n`),
  });

  process.stderr.write(`[${SERVER_NAME}] running (v${SERVER_VERSION})\n`);

  for (const sig of ["SIGINT", "SIGTERM"] as const) {
    process.once(sig, () => {
      stopHaiku();

      process.exit(0);
    });
  }

  process.stdin.on("end", () => {
    stopHaiku();

    process.exit(0);
  });
}
