import { accessSync, constants as fsConstants, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";

const probeCache = new Map<string, boolean>();

let pathExtended = false;

function extendPath() {
  if (pathExtended) {
    return;
  }

  pathExtended = true;

  const home = os.homedir();

  if (home) {
    process.env.PATH = [process.env.PATH, path.join(home, ".local", "bin")].filter(Boolean).join(path.delimiter);
  }
}

function isExecutable(file: string) {
  try {
    accessSync(file, fsConstants.X_OK);

    return true;
  } catch {
    return false;
  }
}

/**
 * Reads a text file.
 *
 * @param file - The file path.
 * @returns The content, or `undefined` when the file is missing or unreadable.
 */
export function readTextIfReadable(file: string) {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return undefined;
  }
}

/**
 * Parses JSON text that must hold an object.
 *
 * @param text - The JSON text, or `undefined` for an unreadable file.
 * @returns The parsed object, or `undefined` for missing text, invalid JSON or a non-object value.
 */
export function parseJsonObject(text: string | undefined) {
  if (text === undefined) {
    return undefined;
  }

  try {
    const value: unknown = JSON.parse(text);

    return typeof value === "object" && value !== null ? value : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Leaves a line on stderr, which Claude Code keeps in its debug log.
 *
 * @param message - What failed and what the server did instead.
 */
export function debug(message: string) {
  process.stderr.write(`[universal-format] ${message}\n`);
}

/**
 * Whether a tool is an executable on PATH (with `~/.local/bin` appended). Cached for the life of the process.
 *
 * @param tool - The executable's name.
 * @returns True when a PATH directory holds an executable of that name.
 */
export function onPath(tool: string) {
  const cached = probeCache.get(tool);

  if (cached !== undefined) {
    return cached;
  }

  extendPath();

  let found = false;

  for (const dir of (process.env.PATH ?? "").split(path.delimiter)) {
    if (!dir) {
      continue;
    }

    if (isExecutable(path.join(dir, tool))) {
      found = true;

      break;
    }
  }

  probeCache.set(tool, found);

  return found;
}
