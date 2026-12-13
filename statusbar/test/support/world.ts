import { mock } from "claude-code/testing";

type On = Parameters<typeof mock.clock>[0];

export const FILES = { "/proj/.git/HEAD": "ref: refs/heads/main\n" } satisfies Record<string, string>;

export type Answer = { exitCode: number; stdout: string };

export type State = {
  context: { tokens?: number; window?: number; percent?: number };
  five?: number;
  seven?: number;
  fail?: boolean;
  hold?: Promise<void>;
  cwd?: string;
  files?: Record<string, string>;
  rabbit?: Answer;
  refuse?: boolean;
  runHold?: Promise<void>;
  envFail?: boolean;
  statFail?: boolean;
  compact?: boolean;
  toolsFail?: boolean;
  others?: Array<string>;
};

type Run = { argv: Array<string>; init: unknown };

export const usage = (remaining: number): Answer => ({ exitCode: 0, stdout: JSON.stringify({ type: "status", phase: "usage", includedReviews: { state: "available", limit: 3, remaining } }) });

function stubs(on: On, state: State) {
  const seen: Array<unknown> = [];
  const logs: Array<string> = [];
  const counts = { invalidate: 0, usage: 0, tools: 0 };
  const runs: Array<Run> = [];
  const files = () => new Map(Object.entries(state.files ?? FILES));

  on("session.cwd", () => ({ value: state.cwd ?? "/proj" }));

  on("fs.exists", (_$, e) => {
    const p = String(e.path);
    const f = files();

    return { value: f.has(p) || [...f.keys()].some((k) => k.startsWith(`${p}/`)) };
  });

  on("fs.read", (_$, e) => {
    const p = String(e.path);
    const text = files().get(p);

    return text === undefined ? { deny: "ENOENT" } : { value: text };
  });

  on("fs.stat", (_$, e) => state.statFail ? { deny: "refused" } : (state.rabbit !== undefined && e.path === "/bin/coderabbit" ? { value: { kind: "file", size: 1, mtimeMs: 0, isLink: false } } : { deny: "ENOENT" }));

  on("env.get", (_$, e) => (state.envFail ? { deny: "refused" } : { value: e.name === "PATH" ? "/bin" : e.name === "HOME" ? "/home/u" : undefined }));

  on("process.run", async (_$, e) => {
    runs.push({ argv: Array.isArray(e.argv) ? e.argv.map(String) : [], init: e.init });

    await state.runHold;

    return state.refuse || state.rabbit === undefined ? { deny: "refused" } : { value: { ...state.rabbit, stderr: "", isStdoutTruncated: false, isStderrTruncated: false } };
  });

  on("session.usage", async () => {
    counts.usage++;

    const answer = {
      startedAt: 0,
      context: { window: 200_000, ...state.context },
      rateLimits: [
        ...(state.five === undefined ? [] : [{ kind: "five_hour", percentUsed: state.five }]),
        ...(state.seven === undefined ? [] : [{ kind: "seven_day", percentUsed: state.seven }]),
      ],
    };

    await state.hold;

    if (state.fail) {
      return { deny: "refused" };
    }

    return { value: answer };
  });

  on("tool.list", () => {
    counts.tools++;

    if (state.toolsFail) {
      return { deny: "refused" };
    }

    return {
      value: [
        { name: "Read", description: "Reads a file", mcp: false },
        ...(state.others ?? []).map((name) => ({ name, description: "Another tool", mcp: true })),
        ...(state.compact ? [{ name: "mcp__smart-compact__compact", description: "Queues a compaction", mcp: true }] : []),
      ],
    };
  });

  on("ui.invalidate", (_$, e, next) => {
    counts.invalidate++;

    return next(e);
  });

  on("ui.render", (_$, e) => {
    const text = typeof e.props === "object" && e.props !== null && "text" in e.props ? e.props.text : undefined;

    seen.push(text);

    return { type: "Text", props: {}, children: ["site"] };
  });

  on("ui.log", (_$, e) => {
    logs.push(String(e.text));

    return { value: undefined };
  });

  on("session.start", () => ({ cwd: "/proj" }));

  on("turn.complete", () => ({ text: "" }));

  on("session.measure", (_$, e) => ({ changed: e.changed }));

  on("session.end", (_$, e) => ({ sessionId: e.sessionId }));

  return { seen, logs, counts, runs };
}

export function world(on: On, state: State) {
  return { clock: mock.clock(on), ...stubs(on, state) };
}
