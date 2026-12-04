const MAX_CHARS = 9000;

/**
 * The entry id a listing line starts with (after an optional star).
 *
 * @param line - A `graphmind memory list` line.
 * @returns The 8-character id, `undefined` when the line has none.
 */
export function entryId(line: string) {
  return /^[\s★]*([0-9a-f]{8})(?![0-9a-zA-Z])/.exec(line)?.[1];
}

/**
 * Keeps the non-empty lines that are not graphmind's `>>` header.
 *
 * @param out - Command or tool output.
 * @returns The lines.
 */
export function listing(out: string) {
  return out.split("\n").filter((l) => l.trim() !== "" && !l.startsWith(">>"));
}

/** One block of a message: lines under an optional title (an empty title puts the lines in as plain text). */
export type Block = {
  /** The heading line, `""` for none. */
  title: string;
  /** The lines under it. */
  lines: Array<string>;
};

/**
 * Puts blocks into a message of at most `max` characters: a block that fits goes in whole, one that does not is cut
 * (when more than 300 characters are left) and marked, later blocks that do not fit are dropped. The lines of a cut
 * block that were shown before the cut count as whole.
 *
 * @param head - Text the message starts with.
 * @param blocks - The blocks in priority order; empty ones are skipped.
 * @param max - The character budget.
 * @returns The text and the lines that went in whole.
 */
export function fit(head: string, blocks: Array<Block>, max: number = MAX_CHARS) {
  let text = head;
  const whole = new Set<string>();

  for (const b of blocks) {
    const body = b.lines.join("\n").trimEnd();

    if (!body) {
      continue;
    }

    const block = b.title ? `${b.title}\n${body}\n\n` : `${body}\n\n`;
    const room = max - text.length;

    if (block.length <= room) {
      text += block;

      for (const l of b.lines) {
        whole.add(l);
      }
    } else if (room > 300) {
      const kept = block.slice(0, room - 60).replace(/[\uD800-\uDBFF]$/, "");
      let end = b.title ? b.title.length + 1 : 0;

      for (const l of b.lines) {
        end += l.length;

        if (end <= kept.length) {
          whole.add(l);
        }

        end += 1;
      }

      text += `${kept}\n[graphmind: cut to fit the hook output limit]\n`;
    }
  }

  return { text, whole };
}
