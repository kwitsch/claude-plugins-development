import assert from "node:assert/strict";
import { test } from "vitest";
import { createHandlers } from "./handlers.ts";
import { buildTools } from "./tools.ts";
import type { ToolTable } from "./tools.ts";

test("every handler of createHandlers except closeAll has a tool entry bound to that very handler, and no entry is extra", () => {
  const h = createHandlers();
  const tools: ToolTable = buildTools(h);

  h.closeAll();

  const names = Object.keys(h).filter((n) => n !== "closeAll").sort();

  assert.deepEqual(Object.keys(tools).sort(), names);

  assert.ok(names.includes("subagent_started"), "the new hook-only tool is a handler");

  const bound = new Map<string, unknown>(Object.entries(h));

  for (const [name, def] of Object.entries(tools)) {
    assert.equal(def.handler, bound.get(name), name);
  }
});

test("subagent_started is a hook-only tool: described, no modelVisible, no input schema", () => {
  const h = createHandlers();
  const tools: ToolTable = buildTools(h);

  h.closeAll();

  const def = Object.entries(tools).find(([name]) => name === "subagent_started")?.[1];

  assert.ok(def, "tool table entry subagent_started");

  assert.match(def.description, /^SubagentStart: /);

  assert.equal(def.modelVisible, undefined);

  assert.equal(def.inputSchema, undefined);
});

test("only file_edited and next_report are model-visible", () => {
  const h = createHandlers();
  const tools: ToolTable = buildTools(h);

  h.closeAll();

  const visible = Object.entries(tools).filter(([, def]) => def.modelVisible === true).map(([name]) => name).sort();

  assert.deepEqual(visible, ["file_edited", "next_report"]);
});
