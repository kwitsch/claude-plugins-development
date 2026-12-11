#!/usr/bin/env node
import { spawn, spawnSync } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { findGraphmind, registered, setupMcpPresent } from "./common.js";

function real(p: string) {
  try {
    return realpathSync(p);
  } catch {
    return resolve(p);
  }
}

/**
 * The git work tree root `dir` is or lies inside (a `.git` entry in it or an ancestor) and not the home directory.
 *
 * @param dir - Absolute directory.
 * @returns The work tree root init may index, or undefined.
 */
export function indexable(dir: string) {
  const home = real(homedir());

  for (let d = real(dir);; d = resolve(d, "..")) {
    if (d === home) {
      return undefined;
    }

    if (existsSync(join(d, ".git"))) {
      return d;
    }

    if (resolve(d, "..") === d) {
      return undefined;
    }
  }
}

function main() {
  const bin = findGraphmind();

  if (!bin) {
    process.stderr.write("graphmind-helper: the graphmind binary was not found, MCP server not started\n");

    process.exit(1);
  }

  process.env.PATH = dirname(bin) + delimiter + (process.env.PATH ?? "");

  const cwd = process.cwd();
  const setupPresent = setupMcpPresent();
  const root = indexable(cwd);

  if (root && !registered(bin)) {
    const init = spawnSync(bin, ["init", "--skip-build"], { cwd: root, stdio: ["ignore", "ignore", "inherit"], timeout: 30_000 });

    if (init.status === 0) {
      spawn(bin, ["build"], { cwd: root, detached: true, stdio: "ignore" }).on("error", (error) => process.stderr.write(`graphmind-helper: could not start the graphmind build: ${error.message}\n`)).unref();
    }
  }

  if (setupPresent) {
    process.exit(0);
  }

  const child = spawn(bin, ["mcp"], { stdio: "inherit" });

  child.on("exit", (code) => process.exit(code ?? 1));

  child.on("error", () => process.exit(1));
}

if (process.argv[1]?.endsWith("mcp.mjs")) {
  main();
}
