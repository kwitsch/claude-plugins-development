import type { JSONRPCErrorResponse, JSONRPCResultResponse } from "@modelcontextprotocol/server";
import { createServer as createHttpServer } from "node:http";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createServer, densityFileOf, readConfig, realFetch, TOOLS } from "./serve.ts";
import { newKnowledge } from "./size/knowledge.ts";
import type { ClaudeRun, Deps, RunClaude } from "./types.ts";

const ANSWER: ClaudeRun = { code: 0, stdout: JSON.stringify({ type: "result", is_error: false, result: "", structured_output: { answers: { q0: { type: "noul", noul: 0.5 } } } }), stderr: "", tooLarge: false, timedOut: false, aborted: false };
const ARGS = { state: "Hello", questions: [{ type: "noul", instructions: "A greeting?" }] };
const MODERN = { _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28" } };

function rpc(deps: Partial<Deps> = {}) {
  const sent: Array<JSONRPCResultResponse | JSONRPCErrorResponse> = [];
  const full: Deps = { fetch: async () => ({ status: 500, text: "" }), runClaude: async () => ANSWER, now: () => 0, densityFile: undefined, ...deps };
  const server = createServer({}, newKnowledge(), full, (m) => void sent.push(m));

  const resultOf = (id: number) => {
    const m = sent.find((x) => x.id === id);

    return m && "result" in m ? m.result : undefined;
  };

  const errorOf = (id: number) => {
    const m = sent.find((x) => x.id === id);

    return m && "error" in m ? m.error : undefined;
  };

  return { ...server, sent, resultOf, errorOf };
}

describe("the request tool", () => {
  it("is the only tool, model-visible, with the code defaults in its descriptions", async () => {
    const t = rpc();

    await t.handle({ jsonrpc: "2.0", id: 1, method: "tools/list" });

    expect(t.resultOf(1)).toEqual({ tools: TOOLS });
    expect(TOOLS).toHaveLength(1);
    expect(TOOLS).toMatchObject([{ name: "request", inputSchema: { properties: { timeout: { description: "Optional: the HTTP timeout of the request in seconds, at most 30. Default: 20." }, overflow: { description: expect.stringMatching(/Default: haiku\.$/) } } } }]);
    expect(JSON.stringify(TOOLS)).not.toContain("the plugin's");
    expect(JSON.stringify(TOOLS)).not.toContain("_meta");
    expect(JSON.stringify(TOOLS)).not.toContain("cancel");
  });

  it("answers a valid call with the JSON array as text only", async () => {
    const t = rpc();

    await t.handle({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "request", arguments: ARGS } });

    expect(t.resultOf(2)).toEqual({ content: [{ type: "text", text: JSON.stringify([{ type: "noul", noul: 0.5 }]) }] });
  });

  it("answers bad input with an isError text that starts with request:", async () => {
    const t = rpc();

    await t.handle({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "request", arguments: { state: "" } } });

    expect(t.resultOf(3)).toEqual({ content: [{ type: "text", text: "request: state must be a non-empty string" }], isError: true });
  });

  it("refuses the removed cancel tool and any other name with -32602", async () => {
    const t = rpc();

    await t.handle({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "cancel", arguments: { callId: "a" } } });

    await t.handle({ jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "requests", arguments: {} } });

    expect(t.errorOf(4)).toMatchObject({ code: -32_602, message: "unknown tool: cancel" });
    expect(t.errorOf(5)).toMatchObject({ code: -32_602 });
  });

  it("notifications/cancelled aborts the call, kills its work and sends no answer", async () => {
    let seen: AbortSignal | undefined;

    const runClaude: RunClaude = (_argv, _stdin, _ms, signal) =>
      new Promise<ClaudeRun>((resolve) => {
        seen = signal;

        signal.addEventListener("abort", () => resolve({ ...ANSWER, code: null, stdout: "", aborted: true }), { once: true });
      });

    const t = rpc({ runClaude });
    const call = t.handle({ jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "request", arguments: ARGS } });

    await vi.waitFor(() => expect(seen).toBeDefined());

    await t.handle({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 7 } });

    await call;

    expect(seen?.aborted).toBe(true);
    expect(t.sent.some((m) => m.id === 7)).toBe(false);
  });
});

describe("both protocol eras", () => {
  it("initialize answers the 2025-11-25 shape", async () => {
    const t = rpc();

    await t.handle({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} });

    expect(t.resultOf(1)).toMatchObject({ protocolVersion: "2025-11-25", capabilities: { tools: {} }, serverInfo: { name: "jev-api" } });
  });

  it("server/discover and a modern tools/list carry resultType and the cache hint", async () => {
    const t = rpc();

    await t.handle({ jsonrpc: "2.0", id: 1, method: "server/discover", params: {} });

    await t.handle({ jsonrpc: "2.0", id: 2, method: "tools/list", params: MODERN });

    expect(t.resultOf(1)).toMatchObject({ resultType: "complete", supportedVersions: ["2026-07-28"], capabilities: { tools: {} }, ttlMs: 3_600_000, cacheScope: "public" });
    expect(t.resultOf(2)).toMatchObject({ resultType: "complete", tools: TOOLS, ttlMs: 3_600_000 });
  });

  it("an unsupported version and an unknown method are errors; a notification gets no answer", async () => {
    const t = rpc();

    await t.handle({ jsonrpc: "2.0", id: 1, method: "tools/list", params: { _meta: { "io.modelcontextprotocol/protocolVersion": "2099-01-01" } } });

    await t.handle({ jsonrpc: "2.0", id: 2, method: "nope" });

    await t.handle({ jsonrpc: "2.0", method: "notifications/initialized" });

    expect(t.errorOf(1)).toMatchObject({ code: -32_022 });
    expect(t.errorOf(2)).toMatchObject({ code: -32_601 });
    expect(t.sent).toHaveLength(2);
  });

  it("onLine ignores blank and non-JSON lines and answers a JSON line", async () => {
    const t = rpc();

    t.onLine("   ");

    t.onLine("{nope");

    t.onLine(JSON.stringify({ jsonrpc: "2.0", id: 9, method: "ping" }));

    await vi.waitFor(() => expect(t.resultOf(9)).toEqual({}));

    expect(t.sent).toHaveLength(1);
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
