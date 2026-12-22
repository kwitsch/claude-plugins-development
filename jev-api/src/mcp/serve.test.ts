import type { JSONRPCMessage, Transport } from "@modelcontextprotocol/server";
import { createServer as createHttpServer } from "node:http";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { Json as JsonValue } from "../shared/basics.ts";
import type { Deps, RunHaiku } from "./deps.ts";
import { createMcpServer, densityFileOf, readConfig, realFetch } from "./serve.ts";
import { newKnowledge } from "./size/knowledge.ts";
import { SPEC } from "./tools.ts";
import { serveStdio } from "./vendor.ts";

const ANSWER = { answers: { q0: { type: "noul", noul: 0.5 } } };
const ARGS = { state: "Hello", questions: [{ type: "noul", instructions: "A greeting?" }] };
const META = { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientInfo": { name: "test", version: "1" }, "io.modelcontextprotocol/clientCapabilities": {} };

function rpc(deps: Partial<Deps> = {}) {
  const sent: Array<JSONRPCMessage> = [];
  const full: Deps = { fetch: async () => ({ status: 500, text: "" }), runHaiku: async () => ANSWER, now: () => 0, densityFile: undefined, ...deps };

  const transport: Transport = {
    start: async () => undefined,
    close: async () => undefined,
    send: async (message) => void sent.push(message),
  };

  serveStdio(() => createMcpServer({}, newKnowledge(), full), { transport, legacy: "reject" });

  const push = (message: JSONRPCMessage) => transport.onmessage?.(message);
  const modern = (id: number, method: string, params: Record<string, JsonValue> = {}) => push({ jsonrpc: "2.0", id, method, params: { ...params, _meta: META } });
  const reply = (id: number) => sent.find((m) => "id" in m && m.id === id);

  const resultOf = (id: number) => {
    const m = reply(id);

    return m && "result" in m ? m.result : undefined;
  };

  const errorOf = (id: number) => {
    const m = reply(id);

    return m && "error" in m ? m.error : undefined;
  };

  return { sent, push, modern, reply, resultOf, errorOf };
}

describe("the request tool", () => {
  it("is the only tool, model-visible, with the code defaults in its descriptions", async () => {
    const t = rpc();

    t.modern(1, "tools/list");

    await vi.waitFor(() => expect(t.resultOf(1)).toBeDefined());

    expect(t.resultOf(1)).toMatchObject({ resultType: "complete", tools: [{ name: "request", description: SPEC.description, inputSchema: { properties: { timeout: { description: "Optional: the HTTP timeout of the request in seconds, at most 30. Default: 20." }, overflow: { description: expect.stringMatching(/Default: haiku\.$/) } } } }] });
    expect(t.resultOf(1)).toHaveProperty("tools.length", 1);
    expect(JSON.stringify(SPEC)).not.toContain("the plugin's");
    expect(JSON.stringify(SPEC)).not.toContain("cancel");
  });

  it("answers a valid call with the JSON array as text only", async () => {
    const t = rpc();

    t.modern(2, "tools/call", { name: "request", arguments: ARGS });

    await vi.waitFor(() => expect(t.resultOf(2)).toBeDefined());

    expect(t.resultOf(2)).toMatchObject({ content: [{ type: "text", text: JSON.stringify([{ type: "noul", noul: 0.5, model: "claude-haiku-5-5" }]) }] });
    expect(t.resultOf(2)).not.toHaveProperty("structuredContent");
  });

  it("answers bad input with an isError text that starts with request:", async () => {
    const t = rpc();

    t.modern(3, "tools/call", { name: "request", arguments: { state: "" } });

    await vi.waitFor(() => expect(t.resultOf(3)).toBeDefined());

    expect(t.resultOf(3)).toMatchObject({ content: [{ type: "text", text: "request: state must be a non-empty string" }], isError: true });
  });

  it("refuses the removed cancel tool and any other name", async () => {
    const t = rpc();

    t.modern(4, "tools/call", { name: "cancel", arguments: { callId: "a" } });

    t.modern(5, "tools/call", { name: "requests", arguments: {} });

    await vi.waitFor(() => expect(t.reply(4) && t.reply(5)).toBeTruthy());

    expect(JSON.stringify(t.errorOf(4) ?? t.resultOf(4))).toContain("cancel");
    expect(JSON.stringify(t.errorOf(5) ?? t.resultOf(5))).toContain("requests");
  });

  it("notifications/cancelled aborts the call, kills its work and sends no answer", async () => {
    let seen: AbortSignal | undefined;

    const runHaiku: RunHaiku = (_prompt, _schema, _ms, signal) =>
      new Promise((resolve) => {
        seen = signal;

        signal.addEventListener("abort", () => resolve(ANSWER), { once: true });
      });

    const t = rpc({ runHaiku });

    t.modern(7, "tools/call", { name: "request", arguments: ARGS });

    await vi.waitFor(() => expect(seen).toBeDefined());

    t.push({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 7 } });

    await vi.waitFor(() => expect(seen?.aborted).toBe(true));

    expect(t.sent.some((m) => "id" in m && m.id === 7)).toBe(false);
  });
});

describe("the modern era only", () => {
  it("server/discover names 2026-07-28 and the tools capability", async () => {
    const t = rpc();

    t.modern(1, "server/discover");

    await vi.waitFor(() => expect(t.resultOf(1)).toBeDefined());

    expect(t.resultOf(1)).toMatchObject({ resultType: "complete", supportedVersions: ["2026-07-28"], capabilities: { tools: {} } });
  });

  it("a 2025-era initialize is refused with the supported revisions", async () => {
    const t = rpc();

    t.push({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "old", version: "1" } } });

    await vi.waitFor(() => expect(t.errorOf(1)).toBeDefined());

    expect(JSON.stringify(t.errorOf(1))).toContain("2026-07-28");
  });
});

describe("configuration", () => {
  it("readConfig trims the four variables and treats blank ones as unset", () => {
    expect(readConfig({ TYPESAFE_API_KEY: " k ", TYPESAFE_BASE_URL: "", JEV_URL: "\t", TYPESAFE_DEFAULT_MODEL: "m" })).toEqual({ key: "k", base: undefined, jevUrl: undefined, model: "m" });
  });

  it("densityFileOf names density.json in a non-blank data directory, nothing otherwise", () => {
    expect(densityFileOf("/data/jev")).toBe(join("/data/jev", "density.json"));
    expect(densityFileOf("  ")).toBeUndefined();
    expect(densityFileOf(undefined)).toBeUndefined();
  });
});

describe("realFetch", () => {
  it("an abort after the headers arrived ends the body read", async () => {
    const server = createHttpServer((_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });

      res.write("{\"partial\":");
    });

    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", resolve);
    });

    const address = server.address();

    if (address === null || typeof address === "string") {
      throw new Error("the test server has no port");
    }

    const spy = vi.spyOn(globalThis, "fetch");

    try {
      const ctl = new AbortController();
      const pending = realFetch(`http://127.0.0.1:${address.port}/`, { method: "POST", headers: {}, body: "{}" }, ctl.signal);
      const response: unknown = spy.mock.results[0]?.value;

      await response;

      ctl.abort();

      await expect(pending).rejects.toThrow("This operation was aborted");
    } finally {
      spy.mockRestore();

      server.closeAllConnections();

      server.close();
    }
  });
});
