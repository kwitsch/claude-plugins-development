import type { Widget } from "../registry/registry.js";
import { refOf } from "../registry/registry.js";
import { gitBranch } from "./git.js";
import { seedDefaults } from "./seed.js";
import type { SeedIo } from "./seed.js";
import type { GitFs, StatusInput, Usage } from "./types.js";
import { contextInfo, statusWidgets } from "./widgets.js";

/** The engine calls the refresh needs, as closures (`register.ts` owns `$`). */
export type StatusIo = GitFs & SeedIo & {
  /** The session's working directory. */
  cwd(): Promise<string>;
  /** `$.session.usage()`. */
  usage(): Promise<Usage>;
  /** Writes one widget into the registry; a deny is a failure. */
  save(widget: Widget): Promise<{ deny: string } | { result: string }>;
};

/** The last saved content per ref (JSON), so an unchanged widget writes nothing. */
export type StatusCache = Map<string, string>;

/**
 * The context fill: Claude Code's percent, else tokens over the window.
 *
 * @param usage - `$.session.usage()`.
 * @returns 0-100, or undefined without a figure.
 */
export function contextPercent(usage: Usage) {
  const c = usage.context;

  return c.percent ?? (c.window ? ((c.tokens ?? 0) / c.window) * 100 : undefined);
}

/**
 * Hides the default-hidden widgets (`seedDefaults`, only with an empty cache: the first refresh after a start, again after
 * a failed one), reads the working directory, git state and usage, builds the
 * statusbar widgets and the infobar's context widget and saves those whose content changed
 * since the last save. A widget whose save rejects is not cached, so the next refresh sends it again.
 *
 * @param io - The engine closures.
 * @param cache - What was saved before; updated in place.
 * @returns The number of widgets saved.
 * @throws The first rejection of a read or a save, after the other saves ran.
 */
export async function refreshStatus(io: StatusIo, cache: StatusCache) {
  if (cache.size === 0) {
    await seedDefaults(io);
  }

  const cwd = await io.cwd();

  const git = await gitBranch(cwd, io);

  const usage = await io.usage();

  const used = (kind: string) => usage.rateLimits?.find((r) => r.kind === kind)?.percentUsed ?? undefined;

  const input: StatusInput = { cwd, isGit: git.isGit, branch: git.branch, root: git.root, worktree: git.worktree, context: contextPercent(usage) ?? undefined, fiveHour: used("five_hour"), sevenDay: used("seven_day") };

  let saved = 0;
  let failure: unknown;

  for (const w of [...statusWidgets(input), contextInfo(input.context)]) {
    const json = JSON.stringify(w);

    if (cache.get(refOf(w)) === json) {
      continue;
    }

    try {
      const r = await io.save(w);

      if ("deny" in r) {
        throw new Error(r.deny);
      }

      cache.set(refOf(w), json);

      saved++;
    } catch (error) {
      failure ??= error;
    }
  }

  if (failure !== undefined) {
    throw failure instanceof Error ? failure : new Error(JSON.stringify(failure));
  }

  return saved;
}
