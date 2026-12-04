// Fixture MCP server for mcp-core.test.ts: one tool with both per-tool options, one with none.
import type { serveMcp } from "../../src/mcp-core.ts";

const core = (await import(process.env["MCP_CORE"] ?? new URL("../../src/mcp-core.ts", import.meta.url).href)) as { serveMcp: typeof serveMcp };

core.serveMcp({
  name: "fixture-visible",
  version: "1.0.0",
  tools: {
    open: { description: "model-visible with a schema", modelVisible: true, inputSchema: { type: "object", properties: { a: { type: "string" } }, required: ["a"] }, handler: () => ({}) },
    hidden: { description: "defaults", handler: () => ({}) },
  },
});
