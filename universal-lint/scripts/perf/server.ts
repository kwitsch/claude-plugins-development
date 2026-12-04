import { spawn } from "node:child_process";
import type { PostToolUseHookInput } from "../../src/hooks/core/hook-types.ts";

export const RUN_TIMEOUT_MS = 120_000;

export type Payload = Partial<PostToolUseHookInput>;

export type Answer = { key?: unknown; context?: unknown; hookSpecificOutput?: unknown; state?: unknown };

type Rpc = { id?: number; result?: { structuredContent?: Answer }; error?: { message?: string } };

const isRpc = (v: unknown): v is Rpc => typeof v === "object" && v !== null;

export interface Server {
  key: string;
  call(tool: string, args: Payload & { wait_ms?: number }): Promise<Answer>;
  close(): Promise<void>;
}

export async function startServer(server: string, session: string, env: NodeJS.ProcessEnv, cwd: string) {
  const child = spawn(server, [], { env, cwd, stdio: ["pipe", "pipe", "pipe"] });

  const closed = new Promise<void>((resolve) => {
    child.on("close", () => resolve());
  });

  child.stderr.resume();

  const waiting = new Map<number, { resolve: (answer: Answer) => void; reject: (e: Error) => void }>();
  let gone: Error | undefined;

  const failAll = (e: Error) => {
    gone ??= e;

    for (const w of waiting.values()) {
      w.reject(e);
    }

    waiting.clear();
  };

  child.on("error", (e) => failAll(e));

  child.on("close", (code) => failAll(new Error(`the server exited (${String(code)}) before it answered`)));

  let id = 0;
  let buf = "";

  child.stdout.setEncoding("utf8").on("data", (d: string) => {
    buf += d;

    for (let i = buf.indexOf("\n"); i >= 0; i = buf.indexOf("\n")) {
      const parsed: unknown = JSON.parse(buf.slice(0, i));

      buf = buf.slice(i + 1);

      if (!isRpc(parsed)) {
        continue;
      }

      const m = parsed;

      if (m.id !== undefined) {
        if (m.error) {
          waiting.get(m.id)?.reject(new Error(`the server answered an error: ${m.error.message ?? JSON.stringify(m.error)}`));
        } else {
          waiting.get(m.id)?.resolve(m.result?.structuredContent ?? {});
        }

        waiting.delete(m.id);
      }
    }
  });

  // oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
  const call = (tool: string, args: Payload & { wait_ms?: number }): Promise<Answer> => {
    if (gone) {
      return Promise.reject(gone);
    }

    const n = ++id;

    return new Promise((resolve, reject) => {
      waiting.set(n, { resolve, reject });

      child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: n, method: "tools/call", params: { name: tool, arguments: args } }) + "\n");
    });
  };

  let key: string;
  const timer = setTimeout(() => child.kill("SIGKILL"), RUN_TIMEOUT_MS);

  try {
    key = String((await call("next_report", { session_id: session, wait_ms: 0 })).key);
  } catch (error) {
    child.kill("SIGKILL");

    await closed;

    throw error;
  } finally {
    clearTimeout(timer);
  }

  return {
    key,
    call,
    close: async () => {
      const timer = setTimeout(() => child.kill("SIGKILL"), RUN_TIMEOUT_MS);

      child.stdin.end();

      await closed;

      clearTimeout(timer);
    },
  };
}
