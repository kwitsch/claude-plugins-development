import { isData } from "./data.ts";
import type { Data, HookFn } from "./types/hook.ts";

interface PositionalTable {
  [method: string]: Array<string> | undefined;
}

const POSITIONAL: PositionalTable = {
  "mcp.connect": ["server"],
  "mcp.call": ["server", "tool", "args"],
  "model.classify": ["text", "labels", "options"],
  "audio.speak": ["text", "..."],
  "ui.toast": ["text", "..."],
  "ui.status": ["text"],
  "ui.log": ["text", "..."],
  "ui.notice": ["tool_use_id", "text"],
  "ui.invalidate": ["event"],
  "fs.read": ["path"],
  "fs.write": ["path", "text"],
  "fs.list": ["path"],
  "fs.exists": ["path"],
  "fs.stat": ["path"],
  "store.get": ["key"],
  "store.set": ["key", "value"],
  "store.delete": ["key"],
  "clock.sleep": ["ms"],
  "http.fetch": ["url", "init"],
  "process.run": ["argv", "init"],
  "env.get": ["name"],
  "env.set": ["name", "value"],
};

export const OPS = new Set([...Object.keys(POSITIONAL), "ui.open", "ui.close", "ui.resolve", "ui.blit", "clock.now", "clock.after", "clock.every", "store.keys", "session.messages", "tool.register", "command.register", "model.complete", "model.fork"]);

export const positionalInput = (event: string, args: Array<unknown>) => {
  const names = POSITIONAL[event];

  if (!names) {
    const first = args[0] ?? {};

    return isData(first) ? first : {};
  }

  const out: Data = {};

  names.forEach((n, i) => (n === "..." ? Object.assign(out, args[i]) : args[i] !== undefined && (out[n] = args[i])));

  return out;
};

export const fits = (matcher: Data | undefined, e: unknown): boolean =>
  matcher === undefined || Object.entries(matcher).every(([k, m]) => {
    const v = isData(e) ? e[k] : undefined;

    if (Array.isArray(m)) {
      return m.includes(v);
    }

    return isData(m) ? isData(v) && fits(m, v) : v === m;
  });

export const selects = (pattern: string, event: string) => pattern === event || pattern === "*" || (pattern.endsWith(".*") && event.startsWith(pattern.slice(0, -1)));

export const parseOn = (event: string, a: HookFn | Data, b?: HookFn) => {
  const fn = b ?? a;

  if (typeof fn !== "function") {
    throw new TypeError(`on("${event}"): no hook function`);
  }

  return { fn, matcher: b === undefined || typeof a === "function" ? undefined : a };
};
