#!/usr/bin/env node
import { execFileSync, spawn } from "node:child_process";
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { availableParallelism, homedir, loadavg, release, tmpdir, totalmem } from "node:os";
import { dirname, join, resolve } from "node:path";
import type { PostToolUseHookInput } from "../src/hooks/core/hook-types.ts";

const ROOT = resolve(import.meta.dirname, "..");
const SERVER = join(ROOT, "plugin/mcp/server.mjs");
const WATCH = join(ROOT, "plugin/hooks/watch-paths.mjs");
const rootManifest: unknown = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
const VERSION = String(typeof rootManifest === "object" && rootManifest !== null && "version" in rootManifest ? rootManifest.version : undefined);
const RUN_TIMEOUT_MS = 120_000;
const TOOLS = ["shellcheck", "ruff", "yamllint", "markdownlint-cli2", "eslint", "oxlint", "stylelint"];
const USAGE = "usage: node universal-lint/scripts/perf.ts [runs=5]";
const SESSION = "perf";

type Answer = { key?: unknown; context?: unknown; hookSpecificOutput?: unknown; state?: unknown };

type Payload = Partial<PostToolUseHookInput>;

type Rpc = { id?: number; result?: { structuredContent?: Answer }; error?: { message?: string } };

const isRpc = (v: unknown): v is Rpc => typeof v === "object" && v !== null;

interface Case {
  name: string;
  cwd: string;
  payload: Payload | null;
  expect: number;
  tool: "file_edited" | "file_changed" | null;
  observable?: "watchPaths" | "skipped";
}

interface Run {
  ms: number;
  status: number | null;
  stdout: string;
  stderr: string;
}

interface Server {
  key: string;
  call(tool: string, args: Payload & { wait_ms?: number }): Promise<Answer>;
  close(): Promise<void>;
}

function git(cwd: string, ...args: Array<string>) {
  execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", ...args], { cwd, stdio: "ignore" });
}

function toolOf(payload: Payload | null) {
  if (payload === null) {
    return null;
  }

  const ev = (payload as { hook_event_name?: unknown }).hook_event_name;

  if (ev === "SessionStart") {
    return null;
  }

  return ev === "FileChanged" ? "file_changed" : "file_edited";
}

const start = (cwd: string) => ({ hook_event_name: "SessionStart", source: "startup", cwd });

interface FileMap {
  [name: string]: string;
}

// oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
function makeFixtures(dir: string): Array<Case> {
  const sh = "#!/bin/sh\necho ok\n";
  const fns = Array.from({ length: 28 }, (_, k) => `export function f${k + 1}(a: number): number { return a + ${k + 1}; }`);

  const files: FileMap = {
    "a.json": "{}\n",
    "a.sh": sh,
    "t.sh": sh,
    "a.py": "x = 1\n",
    "a.yml": "a: 1\n",
    "a.md": "# T\n\nText.\n",
    "a.css": ".a{color:red;}\n",
    "a.ts": ["export const x: number = 1;", "export const y: string = \"2\";", ...fns, ""].join("\n"),
    "tsconfig.json": "{\"compilerOptions\":{\"strict\":true,\"noEmit\":true},\"include\":[\"a.ts\"]}\n",
    ".gitignore": "ign.sh\ndata/\n",
    "ign.sh": sh,
  };

  for (const [name, content] of Object.entries(files)) {
    writeFileSync(join(dir, name), content);
  }

  mkdirSync(join(dir, "data"));

  git(dir, "init", "-q");

  git(dir, "add", "-A");

  git(dir, "commit", "-q", "-m", "fixture");

  const repo = execFileSync("git", ["rev-parse", "--show-toplevel"], { cwd: ROOT, encoding: "utf8" }).trim();
  const post = (tool: string, f: string, extra: { structuredPatch?: unknown } = {}) => ({ hook_event_name: "PostToolUse", tool_name: tool, tool_input: { file_path: join(dir, f), content: tool === "Write" ? files[f] : undefined }, tool_response: { success: true, ...extra }, cwd: dir });
  const changed = (event: string, f: string) => ({ hook_event_name: "FileChanged", event, file_path: join(dir, f), cwd: dir });
  const edit = { structuredPatch: [{ oldStart: 1, oldLines: 2, newStart: 1, newLines: 2, lines: ["-export const x = 1;", "+export const x: number = 1;", " export const y: string = \"2\";"] }] };

  const rows: Array<Omit<Case, "tool">> = [
    { name: "floor node -e 0", cwd: dir, payload: null, expect: 0 },
    { name: "empty payload", cwd: dir, payload: {}, expect: 0 },
    { name: "out-of-scope .json Write", cwd: dir, payload: post("Write", "a.json"), expect: 0 },
    { name: ".sh Write", cwd: dir, payload: post("Write", "a.sh"), expect: 0, observable: "skipped" },
    { name: ".py Write", cwd: dir, payload: post("Write", "a.py"), expect: 0 },
    { name: ".yml Write", cwd: dir, payload: post("Write", "a.yml"), expect: 0 },
    { name: ".md Write", cwd: dir, payload: post("Write", "a.md"), expect: 0 },
    { name: ".css Write (no stylelint config)", cwd: dir, payload: post("Write", "a.css"), expect: 0 },
    { name: ".ts Write (no eslint config)", cwd: dir, payload: post("Write", "a.ts"), expect: 0 },
    { name: ".ts Edit (no eslint config)", cwd: dir, payload: post("Edit", "a.ts", edit), expect: 0 },
    { name: ".mts Write (this repo)", cwd: repo, payload: { hook_event_name: "PostToolUse", tool_name: "Write", tool_input: { file_path: join(repo, "universal-lint/scripts/perf.ts") }, tool_response: { success: true }, cwd: repo }, expect: 0 },
    { name: "FileChanged tracked unchanged", cwd: dir, payload: changed("change", "t.sh"), expect: 0 },
    { name: "FileChanged ignored", cwd: dir, payload: changed("change", "ign.sh"), expect: 0 },
    { name: "FileChanged unlink", cwd: dir, payload: changed("unlink", "a.sh"), expect: 0 },
    { name: "SessionStart fixture", cwd: dir, payload: start(dir), expect: 0, observable: "watchPaths" },
    { name: "SessionStart this repo", cwd: repo, payload: start(repo), expect: 0, observable: "watchPaths" },
  ];

  return rows.map((c) => ({ tool: toolOf(c.payload), ...c }));
}

function stylelintConfigVisible(dir: string) {
  const home = homedir();
  const user = [process.env.XDG_CONFIG_HOME || join(home, ".config"), join(home, "Library", "Preferences")].map((d) => join(d, "stylelint")).find((p) => existsSync(p));

  if (user) {
    return user;
  }

  for (let d = dir;; d = dirname(d)) {
    for (const x of [d, join(d, ".config")]) {
      try {
        const hit = readdirSync(x).find((n) => /^\.?stylelint(rc|\.config)(\.\w+)?$/.test(n));

        if (hit) {
          return join(x, hit);
        }
      } catch {}
    }

    try {
      const manifest: unknown = JSON.parse(readFileSync(join(d, "package.json"), "utf8"));

      if ((typeof manifest === "object" && manifest !== null && "stylelint" in manifest ? manifest.stylelint ?? null : null) !== null) {
        return join(d, "package.json");
      }
    } catch {}

    if (dirname(d) === d) {
      return null;
    }
  }
}

function tscLabel(dir: string) {
  let version: string;

  try {
    version = execFileSync("tsc", ["--version"], { encoding: "utf8" }).trim();
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return "tsc absent";
    }

    throw new Error("tsc --version failed", { cause: error });
  }

  try {
    execFileSync("tsc", ["--noEmit", "-p", join(dir, "tsconfig.json")], { cwd: dir, encoding: "utf8" });
  } catch (error) {
    throw new Error(`fixture tsconfig.json rejected by tsc: ${error instanceof Error && "stdout" in error && typeof error.stdout === "string" ? error.stdout : ""}`, { cause: error });
  }

  return `tsc ${version.replace(/^Version /, "")}`;
}

function onPath(tool: string, path: string) {
  return path.split(":").some((d) => d !== "" && existsSync(join(d, tool)));
}

// oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
function runOnce(c: Case, payloadFile: string, env: NodeJS.ProcessEnv): Promise<Run> {
  return new Promise((done, fail) => {
    const fd = openSync(payloadFile, "r");
    const t0 = process.hrtime.bigint();

    const child = c.payload === null
      ? spawn("node", ["-e", "0"], { cwd: c.cwd, env, stdio: [fd, "pipe", "pipe"] })
      : spawn(WATCH, [], { cwd: c.cwd, env, stdio: [fd, "pipe", "pipe"] });

    closeSync(fd);

    let stdout = "";
    let stderr = "";

    child.stdout?.setEncoding("utf8").on("data", (s: string) => (stdout += s));

    child.stderr?.setEncoding("utf8").on("data", (s: string) => (stderr += s));

    const timer = setTimeout(() => child.kill("SIGKILL"), RUN_TIMEOUT_MS);

    child.on("error", (e) => {
      clearTimeout(timer);

      fail(e);
    });

    child.on("close", (status: number | null) => {
      const ms = Number(process.hrtime.bigint() - t0) / 1e6;

      clearTimeout(timer);

      done({ ms, status, stdout, stderr });
    });
  });
}

async function startServer(env: NodeJS.ProcessEnv, cwd: string) {
  const child = spawn(SERVER, [], { env, cwd, stdio: ["pipe", "pipe", "pipe"] });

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
    key = String((await call("next_report", { session_id: SESSION, wait_ms: 0 })).key);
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

async function runCase(c: Case, payloadFile: string, env: NodeJS.ProcessEnv, s: Server) {
  if (c.tool === null) {
    return runOnce(c, payloadFile, env);
  }

  const args = c.payload !== null && Object.keys(c.payload).length > 0 ? { ...c.payload, session_id: SESSION, key: s.key } : {};
  const t0 = process.hrtime.bigint();

  const answer = await s.call(c.tool, args);

  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  let context = typeof answer.context === "string" ? answer.context : "";

  if (c.tool === "file_changed") {
    const drained = (await s.call("prompt_submitted", { cwd: c.cwd, session_id: SESSION })).hookSpecificOutput;

    if (typeof drained === "object" && drained !== null && "additionalContext" in drained && typeof drained.additionalContext === "string") {
      context = drained.additionalContext;
    }
  }

  return { ms, status: context === "" ? 0 : 2, stdout: "", stderr: context };
}

async function skipped(s: Server, dir: string) {
  await s.call("file_changed", { hook_event_name: "FileChanged", event: "change", file_path: join(dir, "a.sh"), cwd: dir, session_id: SESSION });

  const state = (await s.call("next_report", { session_id: SESSION, key: s.key, wait_ms: 0 })).state;

  await s.call("prompt_submitted", { cwd: dir, session_id: SESSION });

  return state === "timeout";
}

function stats(xs: Array<number>) {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  const med = s.length % 2 === 1 ? s[mid] : (s[mid - 1] + s[mid]) / 2;

  return { med: Math.round(med), min: Math.round(s[0]), max: Math.round(s.at(-1) ?? med) };
}

async function main() {
  const arg = process.argv[2] ?? "5";

  if (process.argv.length > 3 || !/^\d+$/.test(arg) || Number(arg) < 1) {
    console.error(USAGE);

    process.exit(2);
  }

  if (!existsSync(SERVER) || !existsSync(WATCH)) {
    console.error("build first: pnpm --filter universal-lint build");

    process.exit(2);
  }

  const runs = Number(arg);
  const realPath = process.env.PATH ?? "";
  const dirs = realPath.split(":");
  const mnt = dirs.filter((d) => d.startsWith("/mnt/")).length;
  const paths = mnt > 0 ? [realPath, dirs.filter((d) => !d.startsWith("/mnt/")).join(":")] : [realPath];
  const dir = mkdtempSync(join(tmpdir(), "ul-perf-"));
  const servers: Array<Server> = [];

  try {
    const seen = stylelintConfigVisible(dir);

    if (seen) {
      console.error(`skipping the .css row: a stylelint config is visible from the fixture dir (${seen}), so it would not measure the no-config skip`);
    }

    const cases = makeFixtures(dir).filter((c) => !(seen && c.name.startsWith(".css Write")));
    const tsc = tscLabel(dir);
    const data = join(dir, "data");

    cases.forEach((c, i) => writeFileSync(join(data, `p${i}.json`), JSON.stringify(c.payload ?? {})));

    const base: NodeJS.ProcessEnv = { ...process.env, CLAUDE_PLUGIN_DATA: data, UNIVERSAL_LINT_SETTLE_MS: "0" };

    delete base.NODE_OPTIONS;

    const envs = paths.map((PATH) => ({ ...base, PATH }));

    for (const env of envs) {
      servers.push(await startServer(env, dir));
    }

    // oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
    const times = cases.map(() => envs.map((): Array<number> => []));
    const fails = cases.map(() => new Map<string, number>());
    // oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
    const firstErr = cases.map((): string | null => null);
    const load0 = loadavg()[0].toFixed(2);

    for (let round = 0; round <= runs; round++) {
      for (const [v, env] of envs.entries()) {
        for (const [i, c] of cases.entries()) {
          const r = await runCase(c, join(data, `p${i}.json`), env, servers[v]);

          process.stderr.write(".");

          if (round > 0) {
            times[i][v].push(r.ms);
          }

          const labels: Array<string> = [];

          if (r.status === null) {
            labels.push("killed");
          } else if (r.status !== c.expect) {
            labels.push(`expected ${c.expect}, got ${r.status}`);
          }

          if (c.observable === "watchPaths" && !r.stdout.includes("\"watchPaths\"")) {
            labels.push("no watchPaths");
          }

          if (c.observable === "skipped" && !(await skipped(servers[v], dir))) {
            labels.push("a.sh FileChanged after Write not skipped");
          }

          for (const l of labels) {
            fails[i].set(l, (fails[i].get(l) ?? 0) + 1);
          }

          if (labels.length > 0 && firstErr[i] === null) {
            firstErr[i] = r.stderr;
          }
        }
      }
    }

    process.stderr.write("\n");

    const load1 = loadavg()[0].toFixed(2);
    const total = (runs + 1) * envs.length;
    const pathField = mnt > 0 ? `PATH ${dirs.length} dirs (${mnt} on /mnt)` : `PATH ${dirs.length} dirs (0 on /mnt, no-/mnt variant skipped)`;
    const names = mnt > 0 ? ["real PATH", "no /mnt"] : ["PATH"];
    const toolField = paths.map((p, v) => `${names[v]} ${TOOLS.filter((t) => onPath(t, p)).join("+") || "none"}`).join("; ");

    const cell = (xs: Array<number> | undefined) => {
      if (!xs) {
        return "-";
      }

      const s = stats(xs);

      return `${s.med} (${s.min}-${s.max})`;
    };

    const out = [
      `universal-lint ${VERSION} perf, ${new Date().toISOString()}, ${release()}, ${availableParallelism()} cores, ${(totalmem() / 2 ** 30).toFixed(1)} GB RAM, node ${process.version}, ${tsc}, linters found (of ${TOOLS.join("/")}): ${toolField}, local oxlint ${existsSync(join(ROOT, "..", "node_modules", ".bin", "oxlint")) ? "yes" : "no"}, ${pathField}, load ${load0} -> ${load1}, runs ${runs} (+1 warm-up)`,
      "",
      "| Case | real PATH med (min-max) ms | no /mnt med (min-max) ms | status |",
      "| --- | ---: | ---: | --- |",
    ];

    for (const [i, c] of cases.entries()) {
      const status = fails[i].size === 0 ? "ok" : [...fails[i]].map(([l, k]) => `${l} (${k}/${total})`).join("; ");

      out.push(`| ${c.name} | ${cell(times[i][0])} | ${cell(times[i][1])} | ${status} |`);
    }

    for (const [i, c] of cases.entries()) {
      if (firstErr[i] !== null) {
        out.push("", `${c.name} stderr:`, firstErr[i] ?? "");
      }
    }

    console.log(out.join("\n"));

    process.exitCode = fails.some((f) => f.size > 0) ? 1 : 0;
  } finally {
    await Promise.all(servers.map((s) => s.close()));

    rmSync(dir, { recursive: true, force: true });
  }
}

await main().catch((error: unknown) => {
  console.error(error);

  process.exitCode = 2;
});
