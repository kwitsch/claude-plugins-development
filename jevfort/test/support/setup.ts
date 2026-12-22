import { mock } from "claude-code/testing";
import { questionsOf } from "./asked.ts";
import { overridable } from "./behaviors.ts";
import { CWD, JEV_TOOLS, SID } from "./constants.ts";
import { isRecord } from "./records.ts";
import type { Asked, Jev, Msg, On } from "./types.ts";
import { toolLog, widgetLog } from "./ui.ts";
import { NEUTRAL, questionId, REQUEST_TOOL } from "./world.ts";
import type { Dict } from "./world.ts";

/** The options of `setup`: the messages, Jev's answers and what the environment holds; `wrapMocks` lets `over` reach the clock and store stubs (see {@link overridable}). */
export type SetupOpts = { messages: Array<Msg>; jev: Jev; jevModel?: string; cwd?: () => string; files?: Array<string>; links?: Array<string>; packageJson?: object | string; makefile?: string; env?: Record<string, string>; store?: Dict; existsDenied?: boolean; statHangs?: boolean; locks?: Array<string>; sizes?: Record<string, number>; tools?: Array<{ name: string; description: string; mcp: boolean }> | null; wrapMocks?: boolean };

/**
 * Answers every call the mod makes on `$` (one stub per event). The request tool is listed and answered from `jev` in
 * the real MCP result shapes of jev-api 0.8: success `{ result: [{ type: "text", text }], text }`; an `{ __error }`
 * answer or an HTTP status number `{ isError: true, result: [{ type: "text", text }], text }`; a `{ __deny }` answer a
 * refusal `{ deny }`. Any other tool answers `{ result: "tool output" }`.
 *
 * @param testOn - The test's `on`.
 * @param opts - The messages, the fake Jev and what the environment holds.
 * @returns What the stubs saw, the clock, and `over` of {@link overridable}.
 */
export function setup(testOn: On, opts: SetupOpts) {
  const sent: Array<Asked> = [];
  let requestCalls = 0;
  let reads = 0;
  const statted: Array<string> = [];
  const { on, mockOn, over } = overridable(testOn, opts.wrapMocks);
  const env = opts.env ?? {};

  on("env.get", (_$, e) => ({ value: Object.hasOwn(env, String(e.name)) ? env[String(e.name)] : undefined }));

  mock.store(mockOn, opts.store ?? {});

  const clock = mock.clock(mockOn);

  on("session.messages", () => {
    reads++;

    return { value: [...opts.messages] };
  });

  on("session.cwd", () => ({ value: opts.cwd?.() ?? CWD }));

  on("session.id", () => ({ value: SID }));

  on("fs.exists", (_$, e) => (opts.existsDenied ? { deny: "EACCES" } : { value: (Boolean(opts.packageJson) && e.path === `${CWD}/package.json`) || (opts.locks ?? []).some((f) => e.path === `${CWD}/${f}`) }));

  on("fs.stat", (_$, e) => {
    statted.push(String(e.path));

    if (opts.statHangs) {
      return new Promise<never>(() => {});
    }

    const isLink = (opts.links ?? []).includes(String(e.path));

    return isLink || (opts.files ?? []).includes(String(e.path)) ? { value: { kind: "file", size: opts.sizes?.[String(e.path)] ?? 100, mtimeMs: 0, isLink } } : { deny: "ENOENT" };
  });

  on("fs.read", (_$, e) => {
    if (opts.makefile !== undefined && e.path === `${CWD}/Makefile`) {
      return { value: opts.makefile };
    }

    return opts.packageJson && e.path === `${CWD}/package.json` ? { value: typeof opts.packageJson === "string" ? opts.packageJson : JSON.stringify(opts.packageJson) } : { deny: "ENOENT" };
  });

  on("ui.status", () => ({ value: undefined }));

  on("tool.list", () => (opts.tools === null ? { deny: "tool.list failed" } : { value: opts.tools ?? JEV_TOOLS }));

  widgetLog.length = 0;

  toolLog.length = 0;

  on("tool.register", (_$, e) => (toolLog.push(e.name), { value: { tool: `mcp__jevfort__${String(e.name)}` } }));

  on("tool.call", async (_$, e) => {
    if (e.tool === "mcp__widget-space__set_widget") {
      widgetLog.push({ ...e });

      return { result: "ok" };
    }

    if (e.tool !== REQUEST_TOOL) {
      return { result: "tool output" };
    }

    const call = requestCalls++;

    if (opts.tools === null || (opts.tools !== undefined && !opts.tools.some((t) => t.name === REQUEST_TOOL))) {
      throw new Error(`unknown tool ${REQUEST_TOOL}`);
    }

    const asked = questionsOf(e.questions).map((b): Asked => ({ ...b, id: questionId(b.instructions) ?? b.instructions, state: String(e.state), timeout: e.timeout, call }));

    sent.push(...asked);

    const answers = await Promise.all(asked.map(async (q) => opts.jev(q)));

    const errorText = answers.flatMap((a) => (isRecord(a) && typeof a["__error"] === "string" ? [a["__error"]] : []))[0];

    if (errorText !== undefined) {
      return { isError: true, result: [{ type: "text", text: errorText }], text: errorText };
    }

    const denied = answers.flatMap((a) => (isRecord(a) && typeof a["__deny"] === "string" ? [a["__deny"]] : []))[0];

    if (denied !== undefined) {
      return { deny: denied };
    }

    const status = answers.find((a) => typeof a === "number");

    if (status !== undefined) {
      const failure = `request: HTTP ${status}`;

      return { isError: true, result: [{ type: "text", text: failure }], text: failure };
    }

    const raw = answers.find((a) => typeof a === "string");
    const text = raw ?? JSON.stringify(answers.map((a, i) => ({ model: opts.jevModel ?? "d1-2b", ...(isRecord(a) ? a : NEUTRAL[asked[i].type]) })));

    return { result: [{ type: "text", text }], text };
  });

  return { sent, clock, statted, over, calls: () => requestCalls, reads: () => reads };
}
