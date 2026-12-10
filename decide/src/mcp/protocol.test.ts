import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { handle, PROTOCOL, readVersion, VERSION_META_KEY } from "./protocol.ts";
import type { Catalog } from "./skills.ts";

const TEXT = "---\nname: demo\ndescription: \"A demo skill.\"\n---\n\n# demo\n";
const URI = "skill://demo/SKILL.md";
const SKILL = { uri: URI, frontmatter: { name: "demo", description: "A demo skill." }, resources: [{ uri: URI, digest: `sha256:${"0".repeat(64)}`, size: TEXT.length }] };
const CATALOG: Catalog = { skills: [SKILL], files: new Map([[URI, TEXT]]) };
const INFO = { name: "decide-skills", version: "0.1.0" };
const MODERN = { _meta: { [VERSION_META_KEY]: PROTOCOL } };
const DONE = { resultType: "complete", ttlMs: 3_600_000, cacheScope: "public" };

const call = (method: string, params: unknown = MODERN) => handle({ jsonrpc: "2.0", id: 1, method, params }, CATALOG, INFO);

const ok = (result: unknown) => ({ jsonrpc: "2.0", id: 1, result: Object.assign({}, DONE, result) });

const fail = (code: number, message: string, data?: unknown) => ({ jsonrpc: "2.0", id: 1, error: data === undefined ? { code, message } : { code, message, data } });

describe("handle", () => {
  it("server/discover answers the 2026-07-28 shape with the skills extension", () => {
    expect(call("server/discover", {})).toEqual(ok({
      supportedVersions: ["2026-07-28"],
      capabilities: { resources: {}, extensions: { "io.modelcontextprotocol/skills": {} } },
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
    expect(call("skills/list", {})).toEqual(ok({ skills: [SKILL] }));
  });

  it("skills/list lists the catalog", () => {
    expect(call("skills/list")).toEqual(ok({ skills: [SKILL] }));
  });

  it("skills/get answers a known skill", () => {
    expect(call("skills/get", { ...MODERN, uri: URI })).toEqual(ok({ skill: SKILL }));
  });

  it("skills/get refuses an unknown skill with -32602", () => {
    expect(call("skills/get", { ...MODERN, uri: "skill://nope/SKILL.md" })).toEqual(fail(-32_602, "Unknown skill"));
  });

  it("resources/read answers a served file as markdown", () => {
    expect(call("resources/read", { ...MODERN, uri: URI })).toEqual(ok({ contents: [{ uri: URI, mimeType: "text/markdown", text: TEXT }] }));
  });

  it("resources/read refuses an unknown file with -32002", () => {
    expect(call("resources/read", { ...MODERN, uri: "skill://nope/SKILL.md" })).toEqual(fail(-32_002, "Resource not found"));
  });

  it("resources/list and resources/templates/list are empty", () => {
    expect(call("resources/list")).toEqual(ok({ resources: [] }));
    expect(call("resources/templates/list")).toEqual(ok({ resourceTemplates: [] }));
  });

  it("an unknown method answers -32601", () => {
    expect(call("tools/list")).toEqual(fail(-32_601, "Method not found"));
  });

  it("a notification (no id) gets no answer", () => {
    expect(handle({ jsonrpc: "2.0", method: "notifications/initialized" }, CATALOG, INFO)).toBeUndefined();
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
