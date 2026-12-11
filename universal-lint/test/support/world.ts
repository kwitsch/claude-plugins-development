import type { SessionEndInput, SessionStartInput, ToolCallResult, TurnCompleteInput } from "claude-code";
import { mock } from "claude-code/testing";
import type { Engine } from "claude-code/testing";

type On = Parameters<typeof mock.clock>[0];

export type McpArgs = { key?: unknown; session_id?: unknown; wait_ms?: unknown; cwd?: unknown; agent_id?: unknown; tool_input?: unknown };

export type Json = string | number | boolean | null | undefined | Array<Json> | { [key: string]: Json };

export type Answer = Json | Error;

export type Reply = Answer | Promise<Answer>;

export const noop = () => undefined;

export type McpCall = { server: string; tool: string; args: McpArgs };

export type Options = {
  entrypoint?: string | Error;
  answer?: (c: McpCall, n: number) => Reply;
  toolResult?: ToolCallResult;
};

export const START: SessionStartInput = { cwd: "/proj", surface: "terminal", isInteractive: true };
export const DONE: TurnCompleteInput = { turnId: "t1", reason: "answer", answer: "Done.", durationMs: 1, isAborted: false };
export const TYPED: Parameters<Engine["prompt"]["submit"]>[0] = { text: "typed", wait: false, origin: { kind: "composer" } };
export const CLEAR: SessionEndInput = { reason: "clear", sessionId: "S1", resume: { id: "S1" } };

export const SERVER = "plugin:universal-lint:lint";
export const RESULT = { ref: 1, result: { structuredPatch: [{ newStart: 1, lines: ["+x"] }], originalFile: "old\n" }, text: "ok" } satisfies ToolCallResult;

export function serverAnswer(c: McpCall): Answer {
  if (c.args.key === undefined) {
    return { key: "K1", headless: false };
  }

  return c.tool === "next_report" ? { state: "busy" } : {};
}

export function gateServer(epoch = ""): (c: McpCall) => Answer {
  const keys = new Map<string, string>();

  return (c) => {
    const sid = String(c.args.session_id);
    const known = keys.get(sid);

    if (known === undefined) {
      const key = `K${keys.size + 1}${epoch}-${sid}`;

      keys.set(sid, key);

      return { key, headless: false };
    }

    if (c.args.key !== known) {
      return c.tool === "next_report" ? { state: "busy" } : {};
    }

    return c.tool === "next_report" ? { state: "busy" } : { context: `FINDING ${sid} ${known}` };
  };
}

export function world(on: On, o: Options = {}) {
  const calls: Array<McpCall> = [];
  const submitted: Array<string> = [];
  const logs: Array<string> = [];
  const state = { cwd: "/proj", session: "S1" };
  const clock = mock.clock(on);

  on("mcp.connect", () => ({ value: { isConnected: true, server: SERVER } }));

  on("mcp.call", async (_$, e) => {
    const c = { server: String(e.server), tool: String(e.tool), args: typeof e.args === "object" && e.args !== null ? { ...e.args } : {} };

    calls.push(c);

    const a: unknown = await (o.answer ? o.answer(c, calls.length) : serverAnswer(c));

    if (a instanceof Error) {
      return { deny: a.message };
    }

    return { value: { isError: false, content: [{ type: "text" as const, text: JSON.stringify(a) }] } };
  });

  on("ui.log", (_$, e) => {
    logs.push(String(e.text));

    return { value: undefined };
  });

  on("session.id", () => ({ value: state.session }));

  on("session.cwd", () => ({ value: state.cwd }));

  on("env.get", () => (o.entrypoint instanceof Error ? { deny: o.entrypoint.message } : { value: o.entrypoint ?? "cli" }));

  on("prompt.submit", (_$, e) => (submitted.push(String(e.text)), { text: String(e.text) }));

  on("session.start", async () => ({ cwd: "/proj" }));

  on("session.end", async () => ({ sessionId: "S" }));

  on("turn.complete", async () => ({ text: "" }));

  on("tool.call", () => o.toolResult ?? RESULT);

  return { calls, submitted, logs, state, clock };
}

export const polls = (calls: Array<McpCall>): Array<McpCall> => calls.filter((c) => c.tool === "next_report" && c.args.wait_ms === undefined);

export const contextOf = (v: unknown) => ({ context: typeof v === "object" && v !== null && "context" in v ? v.context : undefined });

export const write = async (call: Engine["tool"]["call"], file = "/proj/a.sh", content = "x") => contextOf(await call({ tool: "Write", file_path: file, content }));

export const pollingServer = (states: Array<string>) => (c: McpCall): Answer => {
  if (c.args.key === undefined) {
    return { key: "K1", headless: false };
  }

  if (c.tool !== "next_report" || c.args.wait_ms === 0) {
    return { state: "busy" };
  }

  return { state: states.shift() ?? "busy" };
};
