import assert from "node:assert/strict";
import { test, vi } from "vitest";
import "./server.ts";

test("the server entry answers tools/list on stdin with the six lint tools", async () => {
  const write = vi.spyOn(process.stdout, "write");

  try {
    process.stdin.emit("data", JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) + "\n");

    await new Promise((resolve) => {
      setImmediate(resolve);
    });

    const replies: Array<{ id: number; result: { tools: Array<{ name: string }> } }> = write.mock.calls.flatMap(([chunk]) => {
      try {
        return [JSON.parse(String(chunk))];
      } catch {
        return [];
      }
    });

    const reply = replies.find((r) => r.id === 1);

    assert.ok(reply);

    assert.deepEqual(reply.result.tools.map((t) => t.name).sort(), ["file_changed", "file_edited", "next_report", "prompt_submitted", "stop", "subagent_started"]);
  } finally {
    write.mockRestore();
  }
});
