// Runs under `claude plugin test` via development/scripts/plugin-test.ts (`pnpm --filter taskflow test:plugin`), on a temp
// copy of the built plugin/. Imports the engine's own kit, not vitest (development/wiki/decisions/test-layers.md).
// Covers what only the built register.js shows: it loads and passes the static check, session.start registers the
// three tools, tool.call answers size-task through jev-api's tool and through the model, get-environment with its six
// flags (graphmind: listed and `graphmind which` exits 0), and check-file on a missing file. jev-api, the model, the
// tool list, the session, the files and the CLIs are stubs.
import { expect, mock, test } from "claude-code/testing";

/** The test's `on`, taken from the kit's own types. */
type On = Parameters<typeof mock.clock>[0];

const SIZE_TASK = "mcp__taskflow__size-task";
const GET_ENVIRONMENT = "mcp__taskflow__get-environment";
/** The check-file tool's full name. */
const CHECK_FILE = "mcp__taskflow__check-file";
const JEV_REQUEST = "mcp__jev-api__request";

/** jev-api's result text for one choice answer. */
const answer = (choice: string, p: number) => JSON.stringify([{ type: "choice", choice, confidence: p / 2, probabilities: { S: 0, M: 0, L: 0, XL: 0, [choice]: p } }]);

/**
 * Stubs every engine call of the module. One call per test, before the first `$` call.
 *
 * @param on - The test's `on`.
 * @param jev - What jev-api's tool answers.
 * @param model - What the plain model answers.
 * @returns The bare names registered and the models asked.
 */
function world(on: On, jev: string, model = "L") {
  const registered: string[] = [];
  const models: string[] = [];
  mock.clock(on);
  on("ui.log", () => ({ value: undefined }));
  on("tool.register", (_$, e) => {
    registered.push(String(e.name));
    return { value: { tool: `mcp__taskflow__${String(e.name)}` } };
  });
  on("model.complete", (_$, e) => {
    models.push(String(e.model));
    return { value: { isAnswered: true, text: model, usage: { input_tokens: 1, output_tokens: 1 } } };
  });
  on("session.start", async () => ({ cwd: "/proj" }));
  on("tool.call", (_$, e) => ({ result: e.tool === JEV_REQUEST ? jev : "tool output" }));
  // allow, not ask: a test's own $.tool.call passes tool.check first, and ask denies it (no user to ask)
  on("tool.check", () => ({ decision: "allow" }));
  on("tool.list", () => ({ value: [{ name: "mcp__graphmind__gm_search", description: "", mcp: true }] }));
  on("env.get", (_$, e) => ({ value: String(e.name) === "HOME" ? "/home/u" : undefined }));
  on("session.cwd", () => ({ value: "/proj" }));
  on("session.id", () => ({ value: "s1" }));
  on("session.messages", () => ({ value: [] }));
  on("fs.exists", () => ({ value: false }));
  on("fs.read", () => ({ deny: "ENOENT" }));
  // PATH is unset, so the only binary candidate is ~/.local/bin/<name>: graphmind is installed there, coderabbit is not
  on("fs.stat", (_$, e) => (String(e.path) === "/home/u/.local/bin/graphmind" ? { value: { kind: "file", size: 1 } } : { deny: "ENOENT" }));
  // `graphmind which` exits 0 (a registered checkout); every other run fails
  on("process.run", (_$, e) => ({ value: { exitCode: (e.argv as string[])[1] === "which" ? 0 : 1, stdout: "", stderr: "" } }));
  return { registered, models };
}

test("the built mod loads and session.start registers size-task, get-environment and check-file (session.start)", async ($, on) => {
  const { registered } = world(on, answer("M", 0.9));
  await $.session.start({ source: "startup", cwd: "/proj" });
  expect(registered).toEqual(["size-task", "get-environment", "check-file"]);
});

test("a confident jev-api answer is the size, the model is not asked (tool.call)", async ($, on) => {
  const { models } = world(on, answer("XL", 0.9));
  await $.session.start({ source: "startup", cwd: "/proj" });
  const r = (await $.tool.call({ tool: SIZE_TASK, task: "Move every plugin to a new build", subsystems: ["root - config"] })) as { result?: string; deny?: string };
  expect(r.deny).toBeUndefined();
  expect(r.result).toBe("XL (jev-api, probability 0.90)");
  expect(models).toEqual([]);
});

test("an unsure jev-api answer goes to the model (tool.call)", async ($, on) => {
  const { models } = world(on, answer("M", 0.3), "L");
  await $.session.start({ source: "startup", cwd: "/proj" });
  const r = (await $.tool.call({ tool: SIZE_TASK, task: "Port a plugin" })) as { result?: string };
  expect(r.result).toMatch(/^L \(model claude-opus-5-5; jev-api was unsure: M at probability 0.30\)$/);
  expect(models).toEqual(["claude-opus-5-5"]);
});

test("an invalid call is refused (tool.call)", async ($, on) => {
  world(on, answer("S", 0.9));
  await $.session.start({ source: "startup", cwd: "/proj" });
  expect(JSON.stringify(await $.tool.call({ tool: SIZE_TASK, task: " " }))).toContain("size-task: task must be a non-blank string");
});

test("get-environment answers one JSON object of exactly the six booleans (tool.call)", async ($, on) => {
  world(on, answer("S", 0.9));
  await $.session.start({ source: "startup", cwd: "/proj" });
  const r = (await $.tool.call({ tool: GET_ENVIRONMENT })) as { result?: string; deny?: string };
  expect(r.deny).toBeUndefined();
  const env = JSON.parse(String(r.result)) as Record<string, unknown>;
  expect(Object.keys(env)).toEqual(["jevApi", "graphmind", "ponytail", "coderabbit", "chisle", "advisor"]);
  for (const v of Object.values(env)) expect(typeof v).toBe("boolean");
  expect(env).toEqual({ jevApi: false, graphmind: true, ponytail: false, coderabbit: false, chisle: false, advisor: false });
});

test("a call of another tool passes through the built mod unchanged (tool.call)", async ($, on) => {
  world(on, answer("S", 0.9));
  await $.session.start({ source: "startup", cwd: "/proj" });
  expect(JSON.stringify(await $.tool.call({ tool: "Bash", command: "ls" }))).toContain("tool output");
});

test("check-file answers a missing file with exists false and empty lists (tool.call)", async ($, on) => {
  world(on, answer("S", 0.9));
  await $.session.start({ source: "startup", cwd: "/proj" });
  const r = (await $.tool.call({ tool: CHECK_FILE, path: "/s/missing.json", lenses: true })) as { result?: string; deny?: string };
  expect(r.deny).toBeUndefined();
  expect(r.result).toBe(JSON.stringify({ exists: false, bytes: 0, lensHeaders: [], lensFooters: [] }));
});
