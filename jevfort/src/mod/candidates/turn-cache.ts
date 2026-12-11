import type { Stat } from "../engine/io.js";
import type { Candidate } from "./candidates.js";

/** The mentions already scanned in the request, the steps and the calls of one turn. */
type PathScan = {
  request?: string;
  steps: number;
  calls: Set<number>;
  paths: Set<string>;
};

/** What one turn caches for its candidate builds: stat answers, the mention scan, the cwd and the project's commands. */
export type TurnCache = {
  statted: Map<string, Stat | undefined>;
  scan: PathScan;
  cwd?: string;
  project?: Array<Candidate>;
};

/**
 * A fresh mention scan.
 *
 * @returns The empty scan.
 */
export function newScan() {
  const scan: PathScan = { steps: 0, calls: new Set(), paths: new Set() };

  return scan;
}

/**
 * A fresh turn cache.
 *
 * @returns The empty cache.
 */
export function newCache() {
  const cache: TurnCache = { statted: new Map(), scan: newScan() };

  return cache;
}
