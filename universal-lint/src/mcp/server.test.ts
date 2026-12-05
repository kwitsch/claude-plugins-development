import assert from "node:assert/strict";
import { test, vi } from "vitest";
import "./server.ts";

test("the server entry answers tools/list on stdin with the six lint tools", async () => {
  const write = vi.spyOn(process.stdout, "write");

  process.stdin.emit("data", JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) + "\n");

  await new Promise((resolve) => {
    setImmediate(resolve);
  });

  const reply: { id: number; result: { tools: Array<{ name: string }> } } = JSON.parse(String(write.mock.calls[0][0]));

  assert.equal(reply.id, 1);

  assert.deepEqual(reply.result.tools.map((t) => t.name).sort(), ["file_changed", "file_edited", "next_report", "prompt_submitted", "stop", "subagent_started"]);
});
