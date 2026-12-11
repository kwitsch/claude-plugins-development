import { outside } from "@shared/scope.js";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { dirEntries } from "../core/call-context.js";

/**
 * Whether `name` exists in `dir`, with existsSync's answer exactly. With `prefilter` (by default when the walked path
 * lexically starts with `/mnt/`, WSL 9P/drvfs, several ms per probe; never realpath) one readdirSync per directory
 * and process first rules out names whose upper-cased first path segment is not listed; a listed hit is still
 * confirmed by existsSync (case-insensitive mounts, dangling links), and an unreadable directory falls back to
 * existsSync. Without it this is plain existsSync (ext4 and every path outside `/mnt/`).
 *
 * @param dir - Directory being walked.
 * @param name - Candidate relative to `dir`: a file name or a `path.join` result such as `node_modules/.bin/eslint` (POSIX only, so `/`-separated).
 * @param prefilter - Use the readdir prefilter; defaults to the `/mnt/` gate (tests force it on ext4).
 * @returns True when existsSync(path.join(dir, name)) is true.
 */
export function configExists(dir: string, name: string, prefilter: boolean = dir.startsWith("/mnt/")) {
  if (prefilter) {
    let names = dirEntries.get(dir);

    if (names === undefined) {
      try {
        names = new Set(readdirSync(dir).map((n) => n.toUpperCase()));
      } catch {
        names = null;
      }

      dirEntries.set(dir, names);
    }

    if (names && !names.has(name.split("/", 1)[0].toUpperCase())) {
      return false;
    }
  }

  return existsSync(path.join(dir, name));
}

export function anyConfigExists(dir: string, names: ReadonlyArray<string>) {
  return names.some((n) => configExists(dir, n));
}

export function walkUpToCwd(fileDir: string, cwd: string, checkDir: (dir: string) => string | null) {
  let dir = fileDir;

  for (;;) {
    const found = checkDir(dir);

    if (found) {
      return found;
    }

    if (dir === cwd) {
      break;
    }

    const parent = path.dirname(dir);

    if (parent === dir) {
      break;
    }

    dir = parent;
  }

  return null;
}

export function localBin(name: string, fileDir: string, cwd: string) {
  const rel = path.join("node_modules", ".bin", name);

  return walkUpToCwd(fileDir, cwd, (dir) => (!outside(path.relative(cwd, dir)) && configExists(dir, rel) ? path.join(dir, rel) : null));
}
