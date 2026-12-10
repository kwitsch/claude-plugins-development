// Runs under vitest on src/hooks/register.ts and under `claude plugin test` (pnpm --filter decide test:plugin) on the
// built plugin/hooks/register.js. Imports only the engine's own kit.
import { expect, test } from "claude-code/testing";

test("the mod loads and passes a tool call through", async ($, on) => {
  on("session.start", async () => ({ cwd: "/proj" }));

  on("tool.call", () => ({ result: "ok" }));

  await $.session.start({ source: "startup" });

  expect(JSON.stringify(await $.tool.call({ tool: "Bash", command: "ls" }))).toContain("ok");
});
