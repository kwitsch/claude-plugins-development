import type { serveMcp } from "../../src/mcp-core.ts";

const loaded: unknown = await import(process.env["MCP_CORE"] ?? new URL("../../src/mcp-core.ts", import.meta.url).href);

const isCore = (v: unknown): v is { serveMcp: typeof serveMcp } => typeof v === "object" && v !== null && "serveMcp" in v && typeof v.serveMcp === "function";

if (!isCore(loaded)) {
  throw new Error("mcp-core has no serveMcp");
}

const core = loaded;

core.serveMcp({
  name: "fixture-visible",
  version: "1.0.0",
  tools: {
    open: { description: "model-visible with a schema", modelVisible: true, inputSchema: { type: "object", properties: { a: { type: "string" } }, required: ["a"] }, handler: () => ({}) },
    hidden: { description: "defaults", handler: () => ({}) },
  },
});
