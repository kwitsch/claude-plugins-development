import { readFileSync } from "node:fs";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import process from "node:process";
import { messageOf } from "../../shared/basics.js";
import { isRecord } from "../guards.js";
import { debug } from "../util.js";
import { DEFAULT_CONTEXT_TOKENS, DEFAULT_DENSITY, MAX_DENSITY, MIN_DENSITY, MIN_SAMPLE_TOKENS, PROMPT_OVERHEAD_TOKENS } from "./limits.js";

const DENSITY_ALPHA = 0.2;

const PERSIST_DELTA = 0.1;

/** What one server process knows about System One's size limits; learned from answers, the density kept across sessions in `density.json`. */
export type Knowledge = {
  /** Learned characters per token. */
  density: number;
  /** The density as last written to (or read from) the density file. */
  persisted: number;
  /** How many samples the density holds. */
  samples: number;
  /** The server's context window in tokens. */
  nctx: number;
  /** The endpoint and model `nctx` was learned from; another source resets it. */
  nctxFor?: string;
  /** Whether the density file was read (once per process). */
  loaded: boolean;
};

/**
 * A fresh knowledge: the defaults, nothing read yet.
 *
 * @returns The knowledge.
 */
export function newKnowledge() {
  return { density: DEFAULT_DENSITY, persisted: DEFAULT_DENSITY, samples: 0, nctx: DEFAULT_CONTEXT_TOKENS, loaded: false } satisfies Knowledge;
}

/**
 * Reads the stored density once per process. A missing or unreadable file, bad JSON, a value out of range or no file
 * at all (no data directory) leaves the default density in place.
 *
 * @param k - What the process knows; `loaded` is set by the first call.
 * @param file - The density file, undefined without a data directory.
 */
export function loadKnowledge(k: Knowledge, file: string | undefined) {
  if (k.loaded) {
    return;
  }

  k.loaded = true;
  k.persisted = DEFAULT_DENSITY;

  if (file === undefined) {
    return;
  }

  let stored: unknown;

  try {
    stored = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return;
  }

  const v = isRecord(stored) ? stored["v"] : undefined;

  if (typeof v !== "number" || !Number.isFinite(v) || v < MIN_DENSITY || v > MAX_DENSITY) {
    return;
  }

  k.persisted = v;

  const n = isRecord(stored) ? stored["n"] : undefined;
  const count = typeof n === "number" && Number.isInteger(n) && n > 0 ? n : 0;

  if (k.samples === 0 || k.samples < count) {
    k.density = v;
    k.samples = count;
  }
}

/**
 * Folds one measured prompt into the learned density and writes it to the density file when it moved far enough. A
 * prompt under {@link MIN_SAMPLE_TOKENS} tokens or a count that is not a number teaches nothing. The write is
 * fire-and-forget (directory created, tmp file, rename) and never fails the call.
 *
 * @param k - What the process knows; updated.
 * @param chars - The characters of the prompt: the state plus the questions JSON.
 * @param tokens - The tokens the server counted for it.
 * @param file - The density file, undefined without a data directory (nothing is written).
 */
export function learn(k: Knowledge, chars: number, tokens: unknown, file: string | undefined) {
  if (typeof tokens !== "number" || !Number.isFinite(tokens) || tokens < MIN_SAMPLE_TOKENS) {
    return;
  }

  const sample = chars / (tokens - PROMPT_OVERHEAD_TOKENS);

  if (!Number.isFinite(sample)) {
    return;
  }

  k.density = (1 - DENSITY_ALPHA) * k.density + DENSITY_ALPHA * Math.min(MAX_DENSITY, Math.max(MIN_DENSITY, sample));
  k.samples += 1;

  if (Math.abs(k.density - k.persisted) / k.persisted <= PERSIST_DELTA) {
    return;
  }

  k.persisted = k.density;

  if (file === undefined) {
    return;
  }

  const value = JSON.stringify({ v: k.density, n: k.samples });
  const tmp = `${file}.${process.pid}.tmp`;

  void mkdir(dirname(file), { recursive: true }).then(() => writeFile(tmp, value)).then(() => rename(tmp, file)).catch((error: unknown) => debug(`density not saved: ${messageOf(error)}`));
}
