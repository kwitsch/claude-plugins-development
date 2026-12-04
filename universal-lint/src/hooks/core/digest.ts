import type { Hash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import process from "node:process";

export function createHash(algorithm: string) {
  const crypto: { createHash: (algorithm: string) => Hash } = process.getBuiltinModule?.("node:crypto") ?? createRequire(import.meta.url)("node:crypto");

  return crypto.createHash(algorithm);
}

/**
 * Shared sha256-hex digest of a path string, used to derive both the tsc
 * buildinfo cache key below (tests reuse it too).
 *
 * @param p - Path string to hash.
 * @returns Lowercase sha256 hex digest.
 */
export function hashPath(p: string) {
  return createHash("sha256").update(p).digest("hex");
}

export function fileDigest(fp: string) {
  return digest(readFileSync(fp));
}

export function digest(data: string | Buffer) {
  return createHash("sha256").update(data).digest("base64");
}

export function digestOrNull(fp: string) {
  try {
    return fileDigest(fp);
  } catch {
    return null;
  }
}
