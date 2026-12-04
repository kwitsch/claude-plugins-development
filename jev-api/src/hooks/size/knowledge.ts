import type { Engine } from "../engine-types.js";
import { DEFAULT_DENSITY, MAX_DENSITY, MIN_DENSITY, MIN_SAMPLE_TOKENS, PROMPT_OVERHEAD_TOKENS } from "./limits.js";
import { isRecord } from "../guards.js";

const DENSITY_ALPHA = 0.2;

const PERSIST_DELTA = 0.1;

const DENSITY_KEY = "density";

const STORE_WAIT_MS = 1000;

/** What a module instance knows about System One's size limits; learned from answers, the density kept across sessions. */
export type Knowledge = {
  /** Learned characters per token. */
  density: number;
  /** The density as last written to (or read from) the store; NaN while the store read ran out of time (nothing is written). */
  persisted: number;
  /** How many samples the density holds. */
  samples: number;
  /** The server's context window in tokens. */
  nctx: number;
  /** The endpoint and model `nctx` was learned from; another source resets it. */
  nctxFor?: string;
  /** The read of the stored density: started by the first call, shared by the others. */
  loaded: Promise<void> | undefined;
};

/**
 * Reads the stored density once per module instance (again after a refused read) and waits for it at most
 * {@link STORE_WAIT_MS}; a later answer of a slow store is still applied. Every failure (a missing key, a refused or
 * hanging store, a value out of range) leaves the default density in place.
 *
 * @param $ - The engine.
 * @param k - What the module knows; its `loaded` is set by the first call.
 * @returns A promise that never rejects.
 */
export function loadKnowledge($: Engine, k: Knowledge) {
  const apply = (stored: unknown) => {
    const v = isRecord(stored) ? stored["v"] : undefined;
    const ok = typeof v === "number" && Number.isFinite(v) && v >= MIN_DENSITY && v <= MAX_DENSITY;

    k.persisted = ok ? v : DEFAULT_DENSITY;

    const n = isRecord(stored) ? stored["n"] : undefined;
    const count = typeof n === "number" && Number.isInteger(n) && n > 0 ? n : 0;

    if (ok && (k.samples === 0 || k.samples < count)) {
      k.density = v;
      k.samples = count;
    }
  };

  const failed = () => {
    k.persisted = Number.NaN;
    k.loaded = undefined;
  };

  k.loaded ??= (async () => {
    let timer: { cancel(): void } | undefined;

    try {
      const read = new Promise((resolve) => {
        resolve($.store.get(DENSITY_KEY));
      });

      const late = new Promise<undefined>((resolve) => {
        timer = $.clock.after(STORE_WAIT_MS, () => resolve(undefined));
      });

      let timedOut = false;

      const stored = await Promise.race([read, late.then(() => (timedOut = true, undefined))]);

      if (timedOut) {
        k.persisted = Number.NaN;

        read.then(apply, failed);
      } else {
        apply(stored);
      }
    } catch {
      failed();
    } finally {
      timer?.cancel();
    }
  })();

  return k.loaded;
}

/**
 * Folds one measured prompt into the learned density and writes it to the store when it moved far enough. A prompt
 * under {@link MIN_SAMPLE_TOKENS} tokens or a count that is not a number teaches nothing.
 *
 * @param $ - The engine.
 * @param k - What the module knows; updated.
 * @param chars - The characters of the prompt: the state plus the questions JSON.
 * @param tokens - The tokens the server counted for it.
 */
export function learn($: Engine, k: Knowledge, chars: number, tokens: unknown) {
  if (typeof tokens !== "number" || !Number.isFinite(tokens) || tokens < MIN_SAMPLE_TOKENS) {
    return;
  }

  const sample = chars / (tokens - PROMPT_OVERHEAD_TOKENS);

  if (!Number.isFinite(sample)) {
    return;
  }

  k.density = (1 - DENSITY_ALPHA) * k.density + DENSITY_ALPHA * Math.min(MAX_DENSITY, Math.max(MIN_DENSITY, sample));
  k.samples += 1;

  if (Number.isNaN(k.persisted)) {
    return;
  }

  if (Math.abs(k.density - k.persisted) / k.persisted <= PERSIST_DELTA) {
    return;
  }

  k.persisted = k.density;

  try {
    // oxlint-disable-next-line landmines/no-silent-catch -- best-effort persistence: a failing store never fails a call
    void Promise.resolve($.store.set(DENSITY_KEY, { v: k.density, n: k.samples })).catch(() => undefined);
  } catch {
  }
}
