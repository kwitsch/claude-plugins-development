import type { Io } from "../engine/io.js";
import { redraw, ui } from "../state/ui.js";
import { turn } from "../state/turn.js";
import { JEV_TOOLS, missingJevTools } from "./tools.js";

const JEV_MISSING_TTL_MS = 5000;

/**
 * Applies a tool listing's missing set to the band once (or any listing while the band is stale).
 *
 * @param io - The engine.
 * @param missing - The jev-api tools the listing lacks.
 */
export function jevApply(io: Io, missing: ReadonlyArray<string>) {
  const key = missing.join(", ");

  if (key === ui.jevState && !ui.bandStale) {
    return;
  }

  ui.jevState = key;

  ui.bandStale = false;

  redraw(io);
}

/**
 * The jev-api tools the session lacks: one `tool.list` per turn shared by concurrent hooks, listed again 5 s after a listing that lacked the request tool.
 *
 * @param io - The engine.
 * @returns The missing tool names; empty when jevfort is active.
 */
export async function jevMissing(io: Io) {
  const cached = turn.jevTools;

  if (cached !== undefined && turn.jevMissingAt !== undefined) {
    const now = await io.now().catch(() => Date.now());

    if (turn.jevTools === cached && turn.jevMissingAt !== undefined && now - turn.jevMissingAt >= JEV_MISSING_TTL_MS) {
      turn.jevTools = undefined;

      turn.toolListing = undefined;

      turn.jevMissingAt = undefined;
    }
  }

  if (!turn.jevTools && !turn.running) {
    turn.readBetween = true;
  }

  if (turn.jevTools) {
    return turn.jevTools;
  }

  const listedAt = io.now().catch(() => Date.now());

  const listing: Promise<Array<string>> = (turn.toolListing = io.tools())
    .then((t) => missingJevTools(t.map((x) => x.name)))
    .catch(() => [...JEV_TOOLS])
    .then(async (missing) => {
      const at = missing.length ? await listedAt : undefined;

      if (turn.jevTools === listing) {
        turn.jevMissingAt = at;
      }

      if (ui.jevState !== undefined) {
        jevApply(io, missing);
      }

      return missing;
    });

  turn.jevTools = listing;

  return listing;
}
