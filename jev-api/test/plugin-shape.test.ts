import { existsSync, readFileSync } from "node:fs";
import { URL as NodeURL } from "node:url";
import { describe, expect, it } from "vitest";
import type { Json } from "../src/shared/basics.ts";

const ROOT = new NodeURL("../", import.meta.url);
const read = (name: string) => readFileSync(new NodeURL(name, ROOT), "utf8");
const readJson = (name: string): Json => JSON.parse(read(name));

describe("jev-api is an MCP-server-only plugin", () => {
  it("package.json keeps an empty claudePlugin block, the root test script and no mod test tooling", () => {
    const pkg = readJson("package.json");

    expect(pkg).toHaveProperty("claudePlugin", {});
    expect(pkg).toHaveProperty("scripts", { build: "tsdown", test: "vitest run --config \"$(git rev-parse --show-toplevel)/vitest.config.mts\"" });
    expect(read("package.json")).not.toContain("vitest-plugin-claude-code-mod");
  });

  it("mcp.template.json starts one server, key jev, from src/mcp/server.ts", () => {
    expect(readJson("mcp.template.json")).toEqual({ mcpServers: { jev: { command: "./src/mcp/server.ts", env: { NODE_USE_ENV_PROXY: "$" + "{NODE_USE_ENV_PROXY:-1}" } } } });
  });

  it("ships no hooks module and no mod test config", () => {
    const present = ["hooks.template.json", "vitest.config.ts", "src/hooks", "claude-tests", "test/support"].filter((name) => existsSync(new NodeURL(name, ROOT)));

    expect(present).toEqual([]);
  });

  it("the tsdown config builds the MCP template and the manifest only", () => {
    const config = read("tsdown.config.ts");

    expect(config).toContain("mcpTemplate: \"mcp.template.json\"");
    expect(config).not.toContain("hooksTemplate");
  });
});
