import { execFile } from "node:child_process";
import { accessSync, constants, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";

const NPX_DPRINT = ["--yes", "dprint"];

const NPX_PROBE_TIMEOUT_MS = 10_000;

const NPX_RETRY_MS = 30_000;

const probes = new Map<string, { ok: Promise<boolean>; failedAt?: number }>();

function isExecutableFile(p: string) {
  try {
    accessSync(p, constants.X_OK);

    return statSync(p).isFile();
  } catch {
    return false;
  }
}

function onPath(name: string) {
  for (const dir of (process.env.PATH ?? "").split(":")) {
    if (!dir) {
      continue;
    }

    const p = resolve(dir, name);

    if (isExecutableFile(p)) {
      return p;
    }
  }

  return null;
}

async function runProbe(npx: string) {
  let why: string;

  try {
    const { stdout } = await promisify(execFile)(npx, [...NPX_DPRINT, "--version"], {
      encoding: "utf8",
      timeout: NPX_PROBE_TIMEOUT_MS,
    });

    const out = stdout.trim();

    if (/^dprint \d/.test(out)) {
      return true;
    }

    why = `unexpected output ${JSON.stringify(out)}`;
  } catch (error) {
    why = (error instanceof Error ? error.message : String(error)).replaceAll(/\s+/g, " ").trim();
  }

  process.stderr.write(
    `find-dprint: no dprint on PATH or in $DPRINT_INSTALL/bin (default ~/.dprint/bin), and '${npx} --yes dprint --version' failed (${why}); treating dprint as not installed\n`,
  );

  return false;
}

interface ProbeEntry {
  ok: Promise<boolean>;
  failedAt?: number;
}

function probeNpx(npx: string) {
  const hit = probes.get(npx);
  const age = hit?.failedAt === undefined ? 0 : Date.now() - hit.failedAt;

  if (hit && (hit.failedAt === undefined || (age >= 0 && age < NPX_RETRY_MS))) {
    return hit.ok;
  }

  const entry: ProbeEntry = { ok: runProbe(npx) };

  void entry.ok.then((ok) => {
    if (!ok) {
      entry.failedAt = Date.now();
    }
  });

  probes.set(npx, entry);

  return entry.ok;
}

/**
 * Build the spawn arguments for a dprint subcommand.
 *
 * @param cmd - A command returned by {@link findDprint}.
 * @param args - dprint arguments (subcommand and options).
 * @returns The file to spawn and its argv (the command's own prefix, then `args`).
 */
// oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
export function dprintArgv(cmd: Array<string>, args: Array<string>): [string, Array<string>] {
  const [file, ...pre] = cmd;

  return [file, [...pre, ...args]];
}

/**
 * Find how to run dprint: the first executable `dprint` on `PATH`, else `$DPRINT_INSTALL/bin/dprint`
 * or, without `DPRINT_INSTALL`, `~/.dprint/bin/dprint` (where the install script puts it), else the dprint npm package through the first `npx` on `PATH`, if a probe shows it
 * runs.
 *
 * @remarks
 * `PATH` and the install directory are checked on every call, so a dprint installed later wins over npx. The probe is
 * asynchronous (the MCP server keeps answering other hooks during a cold download) and cached, see {@link probeNpx}.
 *
 * @returns The argv prefix to spawn without a shell (`[dprint]` or `[npx, "--yes", "dprint"]`, absolute first
 * element; build the spawn arguments with {@link dprintArgv}), or `null` when none works.
 */
export async function findDprint() {
  const bin = onPath("dprint");

  if (bin) {
    return [bin];
  }

  const fallback = join(process.env.DPRINT_INSTALL || join(homedir(), ".dprint"), "bin", "dprint");

  if (isExecutableFile(fallback)) {
    return [fallback];
  }

  const npx = onPath("npx");

  return npx && (await probeNpx(npx)) ? [npx, ...NPX_DPRINT] : null;
}
