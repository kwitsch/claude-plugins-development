import { walkToRoot } from "@shared/scope.js";
import { spawn } from "node:child_process";
import type { ChildProcess, SpawnSyncOptionsWithStringEncoding, SpawnSyncReturns } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";
import { configExists } from "../config/config-lookup.js";
import { callCtx } from "../core/call-context.js";
import { createHash } from "../core/digest.js";
import type { LintTool } from "../core/lang-registry.js";
import { MAX_BUFFER_BYTES } from "../core/limits.js";
import { SPAWN_TIMEOUT_MS } from "../core/timeouts.js";
import { onPath } from "./probe.js";

const NPX_SPAWN_TIMEOUT_MS = 55_000;

const NPX_REFRESH_MS = 24 * 60 * 60 * 1000;

const KILL_GRACE_MS = 1000;

const SETTLE_GRACE_MS = 500;

const GROUP_KILL_SIGNALS: Array<NodeJS.Signals> = ["SIGTERM", "SIGINT", "SIGHUP"];

const liveGroups = new Set<number>();

let groupSignalHandlerInstalled = false;

function killGroup(pgid: number, sig: NodeJS.Signals) {
  try {
    process.kill(-pgid, sig);
  } catch {
  }
}

function installSignalHandler() {
  if (groupSignalHandlerInstalled) {
    return;
  }

  groupSignalHandlerInstalled = true;

  const onSignal = (sig: NodeJS.Signals): void => {
    for (const pgid of liveGroups) {
      killGroup(pgid, "SIGKILL");
    }

    liveGroups.clear();

    for (const s of GROUP_KILL_SIGNALS) {
      process.removeListener(s, onSignal);
    }

    process.kill(process.pid, sig);
  };

  for (const s of GROUP_KILL_SIGNALS) {
    process.on(s, onSignal);
  }

  process.on("exit", () => {
    for (const pgid of liveGroups) {
      killGroup(pgid, "SIGKILL");
    }
  });
}

/**
 * Spawn `cmd` as the leader of its own process group (`detached: true`) and resolve with a `SpawnSyncReturns<string>`-
 * shaped result once the child's `close` event fires (both pipes closed, so every grandchild holding them has exited
 * too: a killed tree is reaped before the lint continues). Replaces every lint `spawnSync` call (F18).
 *
 * @remarks
 * `opts` are `buildSpawnOpts` options: `cwd` and `env` go to `spawn`; `stdio` stays `["ignore", "pipe", "pipe"]`, so
 * the child's stdin is `/dev/null` exactly as under spawnSync; `timeout`, `maxBuffer` and `encoding` are applied here
 * (never passed to `spawn`); never `shell`. At `opts.timeout` ms `error` becomes an `Error` with `code` `"ETIMEDOUT"`
 * (as spawnSync) and the group gets SIGTERM, then SIGKILL after `KILL_GRACE_MS`; a child trapping SIGTERM exits
 * normally within the grace (`signal` null, `status` set, `error.code` ETIMEDOUT) or is SIGKILLed (`signal`
 * `"SIGKILL"`). When one stream's bytes exceed `opts.maxBuffer` (`MAX_BUFFER_BYTES`) further chunks of it are
 * discarded, `error.code` is `"ENOBUFS"` and the group is killed with the same SIGTERM/SIGKILL sequence (spawnSync
 * semantics: per stream, child killed). A spawn failure (`error` event before `close`: ENOENT, EACCES) resolves with
 * that error, `status` and `signal` null and empty output; `spawnBin` reads its `code`. The timers are cleared only
 * on resolution (`close` or that pre-spawn `error`), never on `exit`, so a group kill still reaches pipe-holding
 * grandchildren after the leader exited; the SIGKILL timer is a plain timer (no `unref`) and is always cleared. The
 * group's pid is held in `liveGroups` from spawn to resolution so `installSignalHandler`'s handler (installed on the
 * first call) can SIGKILL it when this process is signalled. A call cancelled through `runInCall` spawns nothing (`ECANCELED`) or, while its group runs, kills the group with the timeout sequence. The promise never rejects: every exceptional outcome is
 * in `error`. Residuals: a grandchild that called `setsid` leaves the group and, holding a pipe, delays `close`; the
 * server has no process kill behind it (the hook process had one at its 90 s timeout), so once a timeout, ENOBUFS or
 * a cancel killed the group, `SETTLE_GRACE_MS` after the SIGKILL the promise settles anyway (pipes destroyed,
 * `signal` `"SIGKILL"`, `error` set, the output collected so far), while a leader that exited normally still waits for
 * its timeout; the pid-reuse window between the leader's reap and `close` is microseconds
 * and needs a pid wraparound. Exported for the tests (the timeout argument is the test seam; no env override).
 *
 * @param cmd - Command (bare name resolved on `opts.env.PATH` or `process.env.PATH`, or an absolute path).
 * @param argv - Arguments.
 * @param opts - `buildSpawnOpts` options (`cwd`, `env`, `timeout`, `maxBuffer`).
 * @returns The spawnSync-shaped result: `pid`, `output: [null, stdout, stderr]`, `stdout`, `stderr`, `status`,
 *   `signal`, `error` (undefined when none).
 */
// oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
export function spawnGroup(cmd: string, argv: ReadonlyArray<string>, opts: SpawnSyncOptionsWithStringEncoding): Promise<SpawnSyncReturns<string>> {
  installSignalHandler();

  const maxBuffer = opts.maxBuffer ?? MAX_BUFFER_BYTES;
  const timeout = opts.timeout ?? SPAWN_TIMEOUT_MS;

  return new Promise((resolve) => {
    const sig = callCtx.getStore()?.signal;

    if (sig?.aborted) {
      resolve({ pid: 0, output: [null, "", ""], stdout: "", stderr: "", status: null, signal: null, error: Object.assign(new Error(`spawnGroup ${cmd}: ECANCELED`), { code: "ECANCELED" }) });

      return;
    }

    let error: Error | undefined;
    let done = false;
    let killTimer: NodeJS.Timeout | undefined;
    let child: ChildProcess;

    try {
      child = spawn(cmd, [...argv], { cwd: opts.cwd, env: opts.env, stdio: ["ignore", "pipe", "pipe"], detached: true });
    } catch (error_) {
      error = error_ instanceof Error ? error_ : new Error(String(error_));

      resolve({ pid: 0, output: [null, "", ""], stdout: "", stderr: "", status: null, signal: null, error });

      return;
    }

    const pid = child.pid;

    if (pid !== undefined) {
      liveGroups.add(pid);
    }

    const kill = () => {
      if (pid === undefined || killTimer) {
        return;
      }

      killGroup(pid, "SIGTERM");

      killTimer = setTimeout(() => {
        killGroup(pid, "SIGKILL");

        killTimer = setTimeout(() => {
          child.stdout?.destroy();

          child.stderr?.destroy();

          finish(null, "SIGKILL", Buffer.concat(out).toString("utf8"), Buffer.concat(err).toString("utf8"));
        }, SETTLE_GRACE_MS);
      }, KILL_GRACE_MS);
    };

    const fail = (code: string) => {
      error ??= Object.assign(new Error(`spawnGroup ${cmd}: ${code}`), { code });

      kill();
    };

    const onAbort = () => fail("ECANCELED");

    sig?.addEventListener("abort", onAbort, { once: true });

    const timer = setTimeout(() => fail("ETIMEDOUT"), timeout);
    const out: Array<Buffer> = [];
    const err: Array<Buffer> = [];

    // oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
    const collect = (chunks: Array<Buffer>): (chunk: Buffer) => void => {
      let total = 0;

      return (chunk) => {
        if (total > maxBuffer) {
          return;
        }

        total += chunk.length;

        if (total > maxBuffer) {
          fail("ENOBUFS");
        } else {
          chunks.push(chunk);
        }
      };
    };

    child.stdout?.on("data", collect(out));

    child.stderr?.on("data", collect(err));

    const finish = (status: number | null, signal: NodeJS.Signals | null, stdout: string, stderr: string) => {
      if (done) {
        return;
      }

      done = true;

      clearTimeout(timer);

      sig?.removeEventListener("abort", onAbort);

      if (killTimer) {
        clearTimeout(killTimer);
      }

      if (pid !== undefined) {
        liveGroups.delete(pid);
      }

      resolve({ pid: pid ?? 0, output: [null, stdout, stderr], stdout, stderr, status, signal, error });
    };

    child.on("error", (e) => {
      error = e;

      finish(null, null, "", "");
    });

    child.on("close", (status, signal) => finish(status, signal, Buffer.concat(out).toString("utf8"), Buffer.concat(err).toString("utf8")));
  });
}

async function spawnBin(bin: string, argv: Array<string>, spawnOpts: SpawnSyncOptionsWithStringEncoding) {
  const PATH = process.env.PATH ? path.dirname(bin) + path.delimiter + process.env.PATH : path.dirname(bin);

  const result = await spawnGroup(bin, argv, { ...spawnOpts, env: { ...process.env, PATH } });

  const code = result.error && "code" in result.error ? result.error.code : undefined;

  return code === "ENOENT" || code === "EACCES" ? null : result;
}

async function runNpx(name: string, npmSpec: string, argv: Array<string>, spawnOpts: SpawnSyncOptionsWithStringEncoding, failed: string | null) {
  const npx = () =>
    spawnGroup("npx", ["--yes", npmSpec, ...argv], {
      ...spawnOpts,
      timeout: NPX_SPAWN_TIMEOUT_MS,
      env: { ...(spawnOpts.env ?? process.env), npm_config_update_notifier: "false", npm_config_fund: "false", npm_config_audit: "false" },
    });

  const rel = path.join("node_modules", ".bin", name);

  if (walkToRoot(String(spawnOpts.cwd), (d) => path.join(d, rel) !== failed && configExists(d, rel))) {
    return npx();
  }

  const key = createHash("sha512").update(npmSpec).digest("hex").slice(0, 16);
  const dir = path.join(process.env.npm_config_cache || process.env.NPM_CONFIG_CACHE || path.join(homedir(), ".npm"), "_npx", key);
  const stamp = path.resolve(process.env.CLAUDE_PLUGIN_DATA || tmpdir(), `npx-refreshed-${key}`);
  let fresh = false;

  try {
    const age = Date.now() - lstatSync(stamp).mtimeMs;

    fresh = age >= 0 && age < NPX_REFRESH_MS;
  } catch {
  }

  if (fresh && !existsSync(path.join(dir, "concurrency.lock"))) {
    const cached = await spawnBin(path.join(dir, rel), argv, { ...spawnOpts, timeout: NPX_SPAWN_TIMEOUT_MS });

    if (cached) {
      return cached;
    }
  }

  const result = await npx();

  if (!result.error) {
    try {
      mkdirSync(path.dirname(stamp), { recursive: true });

      writeFileSync(stamp, "");
    } catch {
    }
  }

  return result;
}

export async function runLintTool(tool: LintTool, argv: Array<string>, spawnOpts: SpawnSyncOptionsWithStringEncoding, local: string | null) {
  const viaLocal = local ? await spawnBin(local, argv, spawnOpts) : null;

  if (viaLocal) {
    return viaLocal;
  }

  if (tool.npmSpec && !onPath(tool.name)) {
    return runNpx(tool.name, tool.npmSpec, argv, spawnOpts, local);
  }

  const spawnName = tool.spawnAs?.name ?? tool.name;
  const spawnArgv = tool.spawnAs ? [...tool.spawnAs.args, ...argv] : argv;

  return spawnGroup(spawnName, spawnArgv, spawnOpts);
}

// oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
export function buildSpawnOpts(cwd: string, timeout: number): SpawnSyncOptionsWithStringEncoding {
  return {
    cwd,
    timeout,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: MAX_BUFFER_BYTES,
  };
}
