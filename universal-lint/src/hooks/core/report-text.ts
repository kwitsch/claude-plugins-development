import type { Finding } from "./hook-types.js";
import { MAX_CONTEXT_CHARS } from "./limits.js";

/**
 * Trim, collapse runs of 3+ blank lines to one, and cap at `max` (default MAX_CONTEXT_CHARS). The cut is by code point:
 * a character outside the BMP that straddles the cap is dropped whole, never left as a lone high surrogate (the text
 * travels as JSON to the model, where an ill-formed string would break the request).
 *
 * @param text - Findings text.
 * @param max - Character cap; the skill driver passes MAX_CONTEXT_CHARS times the files of a batched run.
 * @returns The text trimmed, collapsed and capped.
 */
export function truncate(text: string, max = MAX_CONTEXT_CHARS) {
  const collapsed = text.replaceAll(/\n{3,}/g, "\n\n").trim();

  if (collapsed.length <= max) {
    return collapsed;
  }

  const last = collapsed.charCodeAt(max - 1);

  return collapsed.slice(0, last >= 0xd8_00 && last <= 0xdb_ff ? max - 1 : max) + "\n… (truncated)";
}

// eslint-disable-next-line no-control-regex -- stripping ANSI SGR sequences from colorized tool output
export const ANSI_SGR_RE = /\u001b\[[0-9;]*m/g;

export function formatFindings(kept: Array<Finding>, hookEventName: string, label: string) {
  if (kept.length === 0) {
    return {};
  }

  const blocks = kept.map((f) => `${f.tool} found issues in ${f.target}:\n${truncate(f.text)}`);

  return {
    hookSpecificOutput: {
      hookEventName,
      additionalContext: `${label}: ${truncate(blocks.join("\n\n"))}`,
    },
  };
}
