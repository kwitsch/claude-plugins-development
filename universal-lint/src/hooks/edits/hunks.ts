import { isRecord } from "../core/guards.js";
import type { PostToolUseHookInput } from "../core/hook-types.js";

/**
 * Inclusive 0-based line ranges an Edit changed, from the `structuredPatch` hunks of its tool_response: each run of
 * `+` lines, and for a run of only `-` lines (pure deletion) the two lines around the deletion point.
 *
 * @param args - The PostToolUse hook payload.
 * @returns The ranges, or null when the whole file counts as edited (Write, other tool, missing or malformed patch).
 */
export function editRanges(args: PostToolUseHookInput) {
  const patch = args?.tool_response?.structuredPatch;

  if (args?.tool_name !== "Edit" || !Array.isArray(patch)) {
    return null;
  }

  const ranges: Array<[number, number]> = [];

  const hunkList: Array<unknown> = patch;

  for (const h of hunkList) {
    if (!isRecord(h) || typeof h.newStart !== "number" || !Array.isArray(h.lines)) {
      return null;
    }

    let cur = h.newStart - 1;
    let start = -1;
    let deleted = false;

    const flush = () => {
      if (start !== -1) {
        ranges.push([start, cur - 1]);
      } else if (deleted) {
        ranges.push([Math.max(cur - 1, 0), Math.max(cur, 0)]);
      }

      start = -1;

      deleted = false;
    };

    for (const l of h.lines as Array<unknown>) {
      const c = typeof l === "string" ? l[0] : " ";

      if (c === "+") {
        if (start === -1) {
          start = cur;
        }

        cur++;
      } else if (c === "-") {
        deleted = true;
      } else if (c !== "\\") {
        flush();

        cur++;
      }
    }

    flush();
  }

  return ranges;
}

/** One `structuredPatch` hunk with the old-line map that carries earlier edits' ranges through this edit. */
export interface EditHunk {
  /** 1-based first old line as in the patch (the line before the hunk when it has no old lines). */
  oldStart: number;
  /** Old-side lines walked (context and removed). */
  oldLines: number;
  /** 1-based first new line as in the patch. */
  newStart: number;
  /** New-side lines walked (context and added). */
  newLines: number;
  /** One entry per old-side line: its new 0-based line, or -1 when the edit removed it. */
  map: Array<number>;
}

/**
 * The hunks of an Edit with the old-to-new line map of each (the data `editRanges` reads, kept per old line).
 *
 * @param args - The PostToolUse hook payload.
 * @returns The hunks, or null when the whole file counts as edited (Write, other tool, missing or malformed patch).
 */
export function editHunks(args: PostToolUseHookInput) {
  const patch = args?.tool_response?.structuredPatch;

  if (args?.tool_name !== "Edit" || !Array.isArray(patch)) {
    return null;
  }

  const hunks: Array<EditHunk> = [];

  const hunkList: Array<unknown> = patch;

  for (const h of hunkList) {
    if (!isRecord(h) || typeof h.oldStart !== "number" || typeof h.newStart !== "number" || !Array.isArray(h.lines)) {
      return null;
    }

    const map: Array<number> = [];
    let next = h.newStart - 1;

    for (const l of h.lines as Array<unknown>) {
      const c = typeof l === "string" ? l[0] : " ";

      if (c === "\\") {
        continue;
      }

      if (c === "-") {
        map.push(-1);
      } else if (c === "+") {
        next++;
      } else {
        map.push(next++);
      }
    }

    hunks.push({ oldStart: h.oldStart, oldLines: map.length, newStart: h.newStart, newLines: next - (h.newStart - 1), map });
  }

  return hunks;
}

/**
 * Where an old line sits after an edit.
 *
 * @param line - 0-based line before the edit.
 * @param hunks - The edit's hunks in file order.
 * @returns The 0-based line after the edit, or null when the edit removed or replaced it.
 */
export function carryLine(line: number, hunks: ReadonlyArray<EditHunk>) {
  let shift = 0;

  for (const h of hunks) {
    const start = h.oldLines === 0 ? h.oldStart : h.oldStart - 1;

    if (line < start) {
      break;
    }

    if (line < start + h.oldLines) {
      const n = h.map[line - start];

      return n < 0 ? null : n;
    }

    shift += h.newLines - h.oldLines;
  }

  return line + shift;
}
