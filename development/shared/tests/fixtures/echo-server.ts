import type { serveMcp } from "../../src/mcp-core.ts";

const core = (await import(process.env["MCP_CORE"] ?? new URL("../../src/mcp-core.ts", import.meta.url).href)) as { serveMcp: typeof serveMcp };

core.serveMcp({
  name: "fixture-hooks",
  version: "9.8.7",
  tools: {
    echo: { description: "returns its arguments", handler: (args: Record<string, unknown>) => ({ echo: args }) },
    boom: {
      description: "throws",
      handler: () => {
        throw new Error("kaput");
      },
    },
    bigint: { description: "returns a BigInt", handler: () => ({ n: 1n }) },
    watch: {
      description: "answers at once, logs a later abort",
      handler: (_args: never, signal: AbortSignal) => {
        signal.addEventListener("abort", () => process.stderr.write("fixture: watch saw late abort\n"), { once: true });

        return { done: true };
      },
    },
    slow: {
      description: "waits for its abort signal",
      handler: (_args: never, signal: AbortSignal) =>
        new Promise<Record<string, unknown>>((resolve) => {
          signal.addEventListener("abort", () => {
            process.stderr.write("fixture: slow saw abort\n");

            resolve({ late: true });
          }, { once: true });
        }),
    },
  },
  onClose: () => process.stderr.write("fixture: closed\n"),
});
