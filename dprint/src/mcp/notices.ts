import path from "node:path";
import { scopeOf } from "./scope.js";

const notices = new Map<string, Set<string>>();

export const queueNotice = (k: string, fp: string) => {
  notices.set(k, (notices.get(k) ?? new Set()).add(fp));
};

export const takeNotices = (k: string) => {
  const files = notices.get(k) ?? new Set<string>();

  notices.delete(k);

  return files;
};

export function notice(args: { cwd?: string; agent_id?: string; session_id?: string }, event: string, files: Array<string>) {
  const sc = scopeOf(args);

  const name = (p: string) => {
    if (!sc) {
      return p;
    }

    const under = path.relative(sc.realRoot, p);

    return under !== "" && under !== ".." && !under.startsWith(".." + path.sep) && !path.isAbsolute(under) ? under : path.relative(sc.root, p);
  };

  const rel = files.map((p) => JSON.stringify(name(p))).join(", ");

  return {
    hookSpecificOutput: {
      hookEventName: event,
      additionalContext: `dprint reformatted after a change outside Edit/Write: ${rel}. Tool output from before this notice (cat, line lengths, diffs) shows the state BEFORE the formatting. Re-read the file before stating anything about its content and before further string-based edits.`,
    },
  };
}
