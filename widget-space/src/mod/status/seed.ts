import { toggleHidden } from "../registry/registry.js";

/** Refs of built-in widgets that start hidden: the user turns them on in `/widgets`. */
export const DEFAULT_HIDDEN: ReadonlyArray<string> = ["widget-space/context-info"];

/** The store keys and writes `seedDefaults` needs, as closures (`register.ts` owns `$`). */
export type SeedIo = {
  /** The saved refs under `key` of `$.store` (an invalid value reads as none). */
  readStore(key: "hidden" | "seeded"): Promise<Array<string>>;
  /** Saves the hidden refs to `$.store` and `$.state`. */
  saveHidden(hidden: Array<string>): Promise<void>;
  /** Saves the seeded refs to `$.store`. */
  saveSeeded(seeded: Array<string>): Promise<void>;
};

/**
 * Hides each default-hidden ref once: a ref not yet in the saved `seeded` list is added to `hidden` and to `seeded`.
 * Later the user's choice stands, also when they show the widget again (it stays in `seeded`, not in `hidden`).
 * Nothing is written when every ref was seeded before. `hidden` is written first and `seeded` second, so a failure in
 * between is retried at the next call instead of leaving a seeded widget that is shown.
 *
 * @param io - The store closures.
 * @param defaults - The refs hidden by default.
 * @returns The number of refs newly hidden.
 * @throws When a read or write rejects; nothing is lost, the next call tries again.
 */
export async function seedDefaults(io: SeedIo, defaults: ReadonlyArray<string> = DEFAULT_HIDDEN) {
  const seeded = await io.readStore("seeded");

  const fresh = defaults.filter((ref) => !seeded.includes(ref));

  if (fresh.length === 0) {
    return 0;
  }

  const hidden = await io.readStore("hidden");

  await io.saveHidden(fresh.reduce((list, ref) => (list.includes(ref) ? list : toggleHidden(list, ref)), hidden));

  await io.saveSeeded([...seeded, ...fresh]);

  return fresh.length;
}
