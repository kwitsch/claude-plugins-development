import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { handle, LIST_CHANGED, MODE_TOOL_SPEC, PROTOCOL, readVersion, SUBSCRIPTION_META_KEY, VERSION_META_KEY } from "./protocol.ts";
import type { RpcRequest, Session } from "./protocol.ts";
import { SERVED_URI, servedFrom } from "./skills.ts";
import type { Served, Variants } from "./skills.ts";

const served = (description: string): Served => {
  const s = servedFrom(`---\nname: x\ndescription: ${JSON.stringify(description)}\n---\n\n# ${description}\n`);

  if (s === undefined) {
    throw new Error("fixture");
  }

  return s;
};

const INTERACTIVE = served("Interactive procedure.");
const HEADLESS = served("Headless procedure.");
const VARIANTS: Variants = { interactive: INTERACTIVE, headless: HEADLESS };
const INFO = { name: "decide-skills", version: "0.1.0" };
const MODERN = { _meta: { [VERSION_META_KEY]: PROTOCOL } };
const DONE = { resultType: "complete", ttlMs: 3_600_000, cacheScope: "public" };
const LIVE_DONE = { resultType: "complete", ttlMs: 0, cacheScope: "private" };

const fresh = (): Session => ({ mode: "interactive", listens: new Map() });

const send = (session: Session, msg: RpcRequest, variants: Variants = VARIANTS) => handle(msg, variants, INFO, session);

const call = (method: string, params: unknown = MODERN, session: Session = fresh()) => send(session, { jsonrpc: "2.0", id: 1, method, params });

const ok = (result: unknown) => [{ jsonrpc: "2.0", id: 1, result: Object.assign({}, DONE, result) }];

const live = (result: unknown) => [{ jsonrpc: "2.0", id: 1, result: Object.assign({}, LIVE_DONE, result) }];

const fail = (code: number, message: string, data?: unknown) => [{ jsonrpc: "2.0", id: 1, error: data === undefined ? { code, message } : { code, message, data } }];

const setMode = (session: Session, mode: unknown, id = 7) => send(session, { jsonrpc: "2.0", id, method: "tools/call", params: { ...MODERN, name: "skill_mode", arguments: { mode } } });

const toolOk = (id: number, mode: string) => ({ jsonrpc: "2.0", id, result: { resultType: "complete", content: [{ type: "text", text: `mode: ${mode}` }], structuredContent: { mode }, isError: false } });

const listen = (session: Session, id: string, notifications: unknown = { resourcesListChanged: true }) => send(session, { jsonrpc: "2.0", id, method: "subscriptions/listen", params: { ...MODERN, notifications } });

const changed = (subscription: string) => ({ jsonrpc: "2.0", method: LIST_CHANGED, params: { _meta: { [SUBSCRIPTION_META_KEY]: subscription } } });

describe("handle", () => {
  it("server/discover answers the 2026-07-28 shape with the mode tool, resources list-changed and the skills extension", () => {
    expect(call("server/discover", {})).toEqual(ok({
      supportedVersions: ["2026-07-28"],
      capabilities: { tools: {}, resources: { listChanged: true }, extensions: { "io.modelcontextprotocol/skills": {} } },
      _meta: { "io.modelcontextprotocol/serverInfo": INFO },
    }));
  });

  it("ping answers an empty result", () => {
    expect(call("ping")).toEqual(ok({}));
  });

  it("ping with another _meta protocol version is refused with -32022", () => {
    expect(call("ping", { _meta: { [VERSION_META_KEY]: "2025-11-25" } })).toEqual(fail(-32_022, "Unsupported protocol version", { supported: ["2026-07-28"], requested: "2025-11-25" }));
  });

  it("initialize is refused with -32022 and the one supported version", () => {
    expect(call("initialize", { protocolVersion: "2025-11-25" })).toEqual(fail(-32_022, "Unsupported protocol version", { supported: ["2026-07-28"], requested: "2025-11-25" }));
  });

  it("a request with another _meta protocol version is refused with -32022", () => {
    expect(call("skills/list", { _meta: { [VERSION_META_KEY]: "2025-11-25" } })).toEqual(fail(-32_022, "Unsupported protocol version", { supported: ["2026-07-28"], requested: "2025-11-25" }));
  });

  it("a request without _meta is served", () => {
    expect(call("skills/list", {})).toEqual(live({ skills: [INTERACTIVE.skill] }));
  });

  it("tools/list lists the model-visible mode tool", () => {
    expect(call("tools/list")).toEqual(ok({ tools: [MODE_TOOL_SPEC] }));
    expect(MODE_TOOL_SPEC.name).toBe("skill_mode");
    expect(MODE_TOOL_SPEC._meta).toEqual({ ui: { visibility: ["model", "app"] } });
  });

  for (const mode of ["interactive", "headless"] as const) {
    const want = mode === "headless" ? HEADLESS : INTERACTIVE;

    it(`in ${mode} mode skills/list, skills/get and resources/read serve the ${mode} variant under one URI, uncached and private`, () => {
      const session = fresh();

      setMode(session, mode);

      expect(call("skills/list", MODERN, session)).toEqual(live({ skills: [want.skill] }));
      expect(call("skills/get", { ...MODERN, uri: SERVED_URI }, session)).toEqual(live({ skill: want.skill }));
      expect(call("resources/read", { ...MODERN, uri: SERVED_URI }, session)).toEqual(live({ contents: [{ uri: SERVED_URI, mimeType: "text/markdown", text: want.text }] }));
    });
  }

  it("a fresh connection serves the interactive variant", () => {
    expect(call("skills/get", { ...MODERN, uri: SERVED_URI })).toEqual(live({ skill: INTERACTIVE.skill }));
  });

  it("a mode whose variant is missing lists no skill and refuses get and read", () => {
    const session = fresh();

    setMode(session, "headless");

    expect(send(session, { jsonrpc: "2.0", id: 1, method: "skills/list", params: MODERN }, { interactive: INTERACTIVE })).toEqual(live({ skills: [] }));
    expect(send(session, { jsonrpc: "2.0", id: 1, method: "skills/get", params: { ...MODERN, uri: SERVED_URI } }, { interactive: INTERACTIVE })).toEqual(fail(-32_602, "Unknown skill"));
    expect(send(session, { jsonrpc: "2.0", id: 1, method: "resources/read", params: { ...MODERN, uri: SERVED_URI } }, { interactive: INTERACTIVE })).toEqual(fail(-32_002, "Resource not found"));
  });

  it("skills/get refuses an unknown skill with -32602", () => {
    expect(call("skills/get", { ...MODERN, uri: "skill://headless/SKILL.md" })).toEqual(fail(-32_602, "Unknown skill"));
  });

  it("resources/read refuses an unknown file with -32002", () => {
    expect(call("resources/read", { ...MODERN, uri: "skill://nope/SKILL.md" })).toEqual(fail(-32_002, "Resource not found"));
  });

  it("resources/list and resources/templates/list are empty", () => {
    expect(call("resources/list")).toEqual(ok({ resources: [] }));
    expect(call("resources/templates/list")).toEqual(ok({ resourceTemplates: [] }));
  });

  it("an unknown method answers -32601", () => {
    expect(call("prompts/list")).toEqual(fail(-32_601, "Method not found"));
  });

  it("a notification (no id) gets no answer", () => {
    expect(send(fresh(), { jsonrpc: "2.0", method: "notifications/initialized" })).toEqual([]);
  });
});

describe("the mode tool and the listen stream", () => {
  it("subscriptions/listen is acknowledged on the stream with the honoured filter, no result", () => {
    expect(listen(fresh(), "listen:0", { resourcesListChanged: true, toolsListChanged: true })).toEqual([
      { jsonrpc: "2.0", method: "notifications/subscriptions/acknowledged", params: { notifications: { resourcesListChanged: true }, _meta: { [SUBSCRIPTION_META_KEY]: "listen:0" } } },
    ]);
  });

  it("subscriptions/listen without a notifications filter is refused with -32602", () => {
    expect(send(fresh(), { jsonrpc: "2.0", id: 1, method: "subscriptions/listen", params: MODERN })).toEqual(fail(-32_602, "Invalid params: 'notifications' is required and must be a valid SubscriptionFilter"));
  });

  it("a mode change answers the call, then sends the list-changed notification on each stream that asked for it", () => {
    const session = fresh();

    for (const [id, filter] of [["listen:0", { resourcesListChanged: true }], ["listen:1", { toolsListChanged: true }], ["listen:2", { resourcesListChanged: true }]] as const) {
      listen(session, id, filter);
    }

    expect(setMode(session, "headless")).toEqual([toolOk(7, "headless"), changed("listen:0"), changed("listen:2")]);
    expect(session.mode).toBe("headless");
  });

  it("the same mode again answers the call and sends no notification", () => {
    const session = fresh();

    listen(session, "listen:0");

    expect(setMode(session, "interactive")).toEqual([toolOk(7, "interactive")]);

    setMode(session, "headless");

    expect(setMode(session, "headless", 8)).toEqual([toolOk(8, "headless")]);
  });

  it("switching back to interactive notifies again", () => {
    const session = fresh();

    listen(session, "listen:0");

    setMode(session, "headless");

    expect(setMode(session, "interactive", 8)).toEqual([toolOk(8, "interactive"), changed("listen:0")]);
  });

  it("a cancelled listen stream gets no further notification", () => {
    const session = fresh();

    for (const id of ["listen:0", "listen:1"]) {
      listen(session, id);
    }

    expect(send(session, { jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: "listen:0" } })).toEqual([]);
    expect(setMode(session, "headless")).toEqual([toolOk(7, "headless"), changed("listen:1")]);
  });

  for (const mode of ["on", "", 1, undefined]) {
    it(`mode ${JSON.stringify(mode)} is a tool error and changes nothing`, () => {
      const session = fresh();

      listen(session, "listen:0");

      expect(setMode(session, mode)).toEqual([{ jsonrpc: "2.0", id: 7, result: { resultType: "complete", content: [{ type: "text", text: "skill_mode: mode must be one of interactive, headless" }], isError: true } }]);
      expect(session.mode).toBe("interactive");
    });
  }

  it("an unknown tool is refused with -32602", () => {
    expect(call("tools/call", { ...MODERN, name: "other", arguments: {} })).toEqual(fail(-32_602, "Unknown tool"));
  });
});

describe("readVersion", () => {
  const temps: Array<string> = [];

  afterEach(() => {
    for (const dir of temps.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("reads the version from ../.claude-plugin/plugin.json", () => {
    const root = mkdtempSync(join(tmpdir(), "decide-version-"));

    temps.push(root);

    mkdirSync(join(root, ".claude-plugin"));

    writeFileSync(join(root, ".claude-plugin", "plugin.json"), JSON.stringify({ name: "decide", version: "9.8.7" }));

    expect(readVersion(pathToFileURL(join(root, "mcp", "server.mjs")).href)).toBe("9.8.7");
  });

  it("answers 0.0.0 without a manifest", () => {
    const root = mkdtempSync(join(tmpdir(), "decide-version-"));

    temps.push(root);

    expect(readVersion(pathToFileURL(join(root, "mcp", "server.mjs")).href)).toBe("0.0.0");
  });
});
