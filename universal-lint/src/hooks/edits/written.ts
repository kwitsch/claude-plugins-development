import { readFileSync } from "node:fs";
import { digest } from "../core/digest.js";
import { isRecord, isStrings } from "../core/guards.js";
import type { PostToolUseHookInput } from "../core/hook-types.js";
import { capSet } from "../core/limits.js";

export const written = new Map<string, string>();

/**
 * The content a Write/Edit left at its target as the tool reports it: Write's `tool_input.content`, or an Edit's
 * `tool_response.structuredPatch` applied to its `originalFile`. Never read from disk: another writer may already have
 * changed the file when the hook runs.
 *
 * @param args - The PostToolUse hook payload.
 * @returns The content, or null when the payload does not carry it (or the patch does not fit `originalFile`).
 */
export function writtenContent(args: PostToolUseHookInput) {
  if (args?.tool_name === "Write") {
    return typeof args.tool_input?.content === "string" ? args.tool_input.content : null;
  }

  const original = args?.tool_response?.originalFile;
  const patch = args?.tool_response?.structuredPatch;

  if (args?.tool_name !== "Edit" || typeof original !== "string" || !Array.isArray(patch)) {
    return null;
  }

  const src = original.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  let out = "";
  let i = 0;

  const hunkList: Array<unknown> = patch;

  for (const h of hunkList) {
    if (!isRecord(h) || typeof h.oldStart !== "number" || !isStrings(h.lines)) {
      return null;
    }

    const lines = h.lines;
    const old = lines.filter((l) => l[0] === " " || l[0] === "-").length;
    const start = old === 0 ? h.oldStart : h.oldStart - 1;

    if (start < i || start + old > src.length) {
      return null;
    }

    out += src.slice(i, start).join("");

    i = start;

    lines.forEach((l, k) => {
      if (l[0] === " ") {
        out += src[i++];
      } else if (l[0] === "-") {
        i++;
      } else if (l[0] === "+") {
        out += l.slice(1) + (lines[k + 1]?.startsWith("\\") ? "" : "\n");
      }
    });
  }

  return out + src.slice(i).join("");
}

/**
 * Record the digest of the content a Write/Edit produced (`writtenContent`) in the `written` map, so a FileChanged
 * in the same server can skip the file while its content still matches. Not the disk: a write by another program that
 * lands before the hook runs must still differ. Without content the old digest is removed.
 *
 * @param real - Real path of the written file (the digest key).
 * @param content - The content the tool wrote, or null when unknown.
 */
export function recordWritten(real: string, content: string | null) {
  if (content === null) {
    written.delete(real);
  } else {
    capSet(written, real, digest(content));
  }
}

export function recordWrittenFor(s: { fp: string; real: string } | null, args: PostToolUseHookInput) {
  if (s) {
    recordWritten(s.real, writtenContent(args));
  }
}

export function hasForeignLineBreak(fp: string) {
  try {
    return /\r(?!\n)|[\u0085\u2028\u2029]/.test(readFileSync(fp, "utf8"));
  } catch {
    return true;
  }
}
