import { mock } from "claude-code/testing";
import type { On } from "claude-code";
import { JEV_REQUEST } from "./tools.ts";
import type { Jev, Model, World } from "./types.ts";
import { failed } from "./world.fixture.ts";

/**
 * Stubs every `$` op the module uses; `jev` answers jev-api's tool, `model` the plain model call, `world` the probes and
 * the file check, `check` Claude Code's verdict beneath the module (default `allow`). One call per test, before the first
 * `$` call.
 *
 * @param on - The test's `on`.
 * @param opts - What jev-api, the model, the machine and the permission check answer.
 * @returns What the module did: the registered specs, jev-api and model calls, CLI runs, `fs` calls and the fake clock.
 */
export function setup(on: On, opts: { jev?: Jev; model?: Model; world?: World; check?: { decision: "allow" | "ask" | "deny"; rule?: string } } = {}) {
  // oxlint-disable-next-line quality/no-unsafe-dictionary-type -- records the engine's own open event data
  const specs: Array<Record<string, unknown>> = [];
  // oxlint-disable-next-line quality/no-unsafe-dictionary-type -- records the engine's own open event data
  const jevCalls: Array<Record<string, unknown>> = [];
  // oxlint-disable-next-line quality/no-unsafe-dictionary-type -- records the engine's own open event data
  const asked: Array<Record<string, unknown>> = [];
  const runs: Array<Array<string>> = [];
  const inits: Array<unknown> = [];
  const fsCalls: Array<string> = [];
  const w = opts.world ?? {};
  const env = { PATH: "/usr/bin", HOME: "/home/u", ...w.env };
  const files = w.files ?? {};
  const dirs = w.dirs ?? [];
  const refused = { deny: "blocked" };
  const clock = mock.clock(on);

  on("tool.register", async (_$, e) => {
    specs.push(e);

    return { value: { tool: `mcp__taskflow__${String(e.name)}` } };
  });

  on("tool.call", (_$, e) => {
    if (e.tool !== JEV_REQUEST) {
      return { result: "other" };
    }

    jevCalls.push(e);

    return opts.jev ?? { deny: "request: not installed" };
  });

  on("tool.check", () => opts.check ?? { decision: "allow" });

  on("model.complete", (_$, e) => {
    asked.push(e);

    return opts.model ?? failed;
  });

  on("ui.log", () => ({ value: undefined }));

  on("session.start", async (_$, e) => ({ cwd: e.cwd }));

  on("tool.list", () => (w.refuse ? refused : { value: (w.tools ?? []).map((name) => ({ name, description: "", mcp: true })) }));

  on("env.get", (_$, e) => (w.refuse ? refused : { value: env[String(e.name)] }));

  on("session.cwd", () => (w.refuse ? refused : { value: w.cwd ?? "/proj" }));

  on("session.id", () => (w.refuse || w.refuseId ? refused : { value: w.sessionId ?? "s1" }));

  on("session.messages", async () => {
    await w.messagesGate;

    return w.refuse ? refused : { value: w.messages ?? [] };
  });

  on("fs.exists", (_$, e) => {
    const p = String(e.path);

    fsCalls.push(`exists ${p}`);

    return w.refuse ? refused : { value: Object.hasOwn(files, p) || dirs.includes(p) };
  });

  on("fs.read", (_$, e) => {
    const p = String(e.path);

    fsCalls.push(`read ${p}`);

    if (w.hangRead) {
      return new Promise(() => {});
    }

    return !w.refuse && Object.hasOwn(files, p) ? { value: files[p] } : { deny: "ENOENT" };
  });

  on("fs.stat", async (_$, e) => {
    const p = String(e.path);

    fsCalls.push(`stat ${p}`);

    if (w.refuse) {
      return { deny: "ENOENT" };
    }

    if ((w.bins ?? []).includes(p)) {
      await w.binGate;

      return { value: { kind: "file", size: 1, mtimeMs: 0, isLink: false } };
    }

    if (dirs.includes(p)) {
      return { value: { kind: "dir", size: 0, mtimeMs: 0, isLink: false } };
    }

    if (Object.hasOwn(files, p)) {
      return { value: { kind: "file", size: w.sizes?.[p] ?? new TextEncoder().encode(files[p]).length, mtimeMs: 0, isLink: false } };
    }

    return { deny: "ENOENT" };
  });

  on("process.run", (_$, e) => {
    const argv: Array<string> = Array.isArray(e.argv) ? [...e.argv] : [];

    runs.push(argv);

    inits.push(e.init);

    if (w.refuse) {
      return refused;
    }

    if (argv[1] === "which") {
      return w.which === "hang" ? new Promise(() => {}) : { value: { ...(w.which ?? { exitCode: 1, stdout: "" }), stderr: "", isStdoutTruncated: false, isStderrTruncated: false } };
    }

    if (argv[1] === "auth") {
      return w.auth === "hang" ? new Promise(() => {}) : { value: { ...(w.auth ?? { exitCode: 1, stdout: "" }), stderr: "", isStdoutTruncated: false, isStderrTruncated: false } };
    }

    return { value: { ...(w.usage ?? { exitCode: 0, stdout: "{}" }), stderr: "", isStdoutTruncated: false, isStderrTruncated: false } };
  });

  return { specs, jevCalls, asked, runs, inits, fsCalls, clock };
}
