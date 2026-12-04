import { walkToRoot } from "@shared/scope.js";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { elapsedMs } from "../core/call-context.js";
import { EXT_MAP, TYPE_CHECK_EXTS } from "../core/lang-registry.js";
import { FILE_CHANGED_SLOTS } from "../core/limits.js";
import { CARGO_SPAWN_TIMEOUT_MS, FILE_CHANGED_BUDGET_MS, SPAWN_TIMEOUT_MS, TSC_SPAWN_TIMEOUT_MS } from "../core/timeouts.js";

let slotsHeld = 0;

const slotWaiters: Array<(release: () => void) => void> = [];

function slotRelease(): () => void {
  let done = false;

  return () => {
    if (done) {
      return;
    }

    done = true;

    const next = slotWaiters.shift();

    if (next) {
      next(slotRelease());
    } else {
      slotsHeld--;
    }
  };
}

/**
 * Claim one of `FILE_CHANGED_SLOTS` FileChanged slots of this server process. While every slot is held, waits in
 * arrival order (FIFO, no polling) until a release hands one on or `elapsedMs()` (call time; process uptime outside a
 * call) reaches `untilMs`; a deadline already past gives one try and no wait. Per process only: sessions of other
 * server processes share no slot (R2).
 *
 * @param untilMs - Elapsed call time (ms) after which waiting gives up.
 * @returns The slot's release function (call it once the lint ended; a second call does nothing), or null when none
 *   came free in time.
 */
// oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
export async function acquireSlot(untilMs: number): Promise<(() => void) | null> {
  if (slotsHeld < FILE_CHANGED_SLOTS) {
    slotsHeld++;

    return slotRelease();
  }

  const left = untilMs - elapsedMs();

  if (left <= 0) {
    return null;
  }

  return new Promise((resolve) => {
    const waiter = (release: () => void) => {
      clearTimeout(timer);

      resolve(release);
    };

    const timer = setTimeout(() => {
      const i = slotWaiters.indexOf(waiter);

      if (i >= 0) {
        slotWaiters.splice(i, 1);
      }

      resolve(null);
    }, Math.min(left, 2 ** 31 - 1));

    slotWaiters.push(waiter);
  });
}

/** Concurrent `git status` spawns of FileChanged calls in this server process (`admitGit`). */
export const GIT_GATE_MAX = 8;

let gitActive = 0;

const gitWaiting: Array<() => void> = [];

/**
 * Waits for one of `GIT_GATE_MAX` concurrent `git status` spawns of FileChanged calls (FIFO). A spawn forks
 * synchronously on the server's one event loop, so a burst of events (a branch switch, a formatter run) that spawned
 * all of them at once would hold up every other tool call of the server; admitted in turn, the spawns interleave with
 * them. Separate from the lint slots, which a lint holds for its whole run.
 *
 * @returns The release function: call it once the spawn ended (a second call does nothing).
 */
export async function admitGit() {
  if (gitActive >= GIT_GATE_MAX) {
    await new Promise<void>((resolve) => {
      gitWaiting.push(resolve);
    });
  } else {
    gitActive++;
  }

  let done = false;

  return () => {
    if (done) {
      return;
    }

    done = true;

    const next = gitWaiting.shift();

    if (next) {
      next();
    } else {
      gitActive--;
    }
  };
}

export function gitDirOf(dir: string) {
  let found: string | null = null;

  try {
    walkToRoot(dir, (d) => {
      const dotGit = path.join(d, ".git");

      if (!existsSync(dotGit)) {
        return false;
      }

      if (statSync(dotGit).isDirectory()) {
        found = dotGit;
      } else {
        const m = /^gitdir:(.*)$/m.exec(readFileSync(dotGit, "utf8"));
        const named = m?.[1]?.trim();

        if (named) {
          found = path.resolve(d, named);
        }
      }

      return true;
    });
  } catch {
    return null;
  }

  return found;
}

/**
 * Elapsed call time (ms, `elapsedMs`) at which FileChanged's slot wait gives up for a file: what is left of `FILE_CHANGED_BUDGET_MS`
 * once the file's nominal lint budget is reserved, chain + `tsc` kept as the sum for the sequential oxlint-`typeCheck`
 * fallback (`.ts`-family 10 s, `.rs` 40 s, any other extension 55 s; see `FILE_CHANGED_BUDGET_MS`).
 *
 * @param ext - The file's lower-cased extension with its dot.
 * @returns The slot-wait deadline in ms of call time.
 */
export function slotDeadlineMs(ext: string) {
  return FILE_CHANGED_BUDGET_MS - (EXT_MAP[ext] === "rust" ? CARGO_SPAWN_TIMEOUT_MS : SPAWN_TIMEOUT_MS) - (TYPE_CHECK_EXTS.has(ext) ? TSC_SPAWN_TIMEOUT_MS : 0);
}
