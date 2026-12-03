// Wiring of the built plugin (hooks.json, shipped files, `claude plugin validate`); the hook's behaviour is tested in
// claude-tests/register.test.ts.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { expect, test as plain } from "vitest";
import { PLUGIN, readPluginJson } from "./support/plugin.ts";

plain("hooks.json is exactly the mods module list of the built entry", () => {
  expect(readPluginJson("hooks/hooks.json")).toEqual({ modules: ["./register.js"] });
  expect(existsSync(join(PLUGIN, "hooks/register.js"))).toBe(true);
});

plain("no helper module, old command hook, MCP server or launcher ships", () => {
  for (const gone of ["hooks/register.mjs", "hooks/lib.mjs", "hooks/reroute.mjs", "hooks/reroute-guide.mjs", "shared", "mcp", ".mcp.json", "bin"]) {
    expect(existsSync(join(PLUGIN, gone)), gone).toBe(false);
  }
});

const hasClaude = spawnSync("claude", ["--version"], { encoding: "utf8" }).status === 0;

plain.skipIf(!hasClaude)("claude plugin validate passes and lists the tool.call hook", () => {
  const r = spawnSync("claude", ["plugin", "validate", PLUGIN], { encoding: "utf8" });
  expect(r.status, r.stdout + r.stderr).toBe(0);
  expect(r.stdout + r.stderr).toContain("./register.js hooks: tool.call{tool=Agent|Task}");
});
