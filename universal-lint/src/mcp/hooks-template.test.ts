import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { URL as NodeURL } from "node:url";
import { test } from "vitest";
import { createHandlers } from "./handlers.ts";
import { buildTools } from "./tools.ts";

interface McpToolHook {
  type: string;
  server: string;
  tool: string;
  timeout: number;
  statusMessage: string;
  input: Record<string, string>;
}

const template: { hooks: Record<string, Array<{ matcher?: string; hooks: Array<McpToolHook> }>> } = JSON.parse(readFileSync(new NodeURL("../../hooks.template.json", import.meta.url), "utf8"));

test("SubagentStart: one mcp_tool hook without a matcher calls subagent_started with the session and the agent", () => {
  const entries = template.hooks.SubagentStart;

  assert.equal(entries.length, 1);

  assert.equal(entries[0].matcher, undefined, "every agent type");

  assert.equal(entries[0].hooks.length, 1);

  const hook = entries[0].hooks[0];

  assert.equal(hook.type, "mcp_tool");

  assert.equal(hook.server, "plugin:universal-lint:lint");

  assert.equal(hook.tool, "subagent_started");

  assert.equal(hook.timeout, 10);

  assert.equal(hook.statusMessage, "universal-lint: tracking the subagent");

  assert.deepEqual(hook.input, { cwd: "${cwd}", session_id: "${session_id}", agent_id: "${agent_id}" });
});

test("every mcp_tool hook of the template names a tool the handlers implement and the server serves", () => {
  const h = createHandlers();
  const served = buildTools(h);
  const implemented = new Set(Object.entries(h).filter(([, fn]) => typeof fn === "function").map(([name]) => name));
  const tools = Object.values(template.hooks).flatMap((entries) => entries.flatMap((e) => e.hooks.filter((x) => x.type === "mcp_tool").map((x) => x.tool)));

  h.closeAll();

  assert.ok(tools.length >= 5);

  for (const tool of tools) {
    assert.ok(implemented.has(tool), tool);

    assert.ok(Object.hasOwn(served, tool), `${tool} is in the served tool table`);
  }
});
