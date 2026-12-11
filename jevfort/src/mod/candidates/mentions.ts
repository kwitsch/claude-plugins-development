const PATH = /(?:^|[\s`'"([])((?:~|\.{1,2})?\/?[\w@.-]+(?:\/[\w@.-]+)*\.[A-Za-z][A-Za-z0-9]{0,7})(?=[.?!]*(?:$|[\s`'"),:;\]]))/g;
const QUOTED = /`([^`\n]{1,60})`|"([^"\n]{1,60})"/g;
const MAX_SEARCHES = 3;

/**
 * File paths mentioned in `texts`, deduplicated, without versions, URLs and `..` paths.
 *
 * @param texts - The request and the turn's texts.
 * @param seen - Paths found by earlier calls of the turn, extended here (a fresh set by default).
 * @returns The paths as written, the earlier ones first.
 */
export function mentionedPaths(texts: ReadonlyArray<string>, seen: Set<string> = new Set()) {
  for (const text of texts) {
    const spans = [...text.matchAll(QUOTED)].map((q) => [q.index, q.index + q[0].length] as const);
    let si = 0;

    for (const m of text.matchAll(PATH)) {
      const p = m[1];
      const start = m.index + m[0].length - p.length;

      while (si < spans.length && spans[si][1] <= start) {
        si++;
      }

      const [a, b] = spans[si] ?? [0, 0];

      if (start > a && start < b && /^(\S+\s+|\S*\/[^\s.]*\s.*\s)$/.test(text.slice(a + 1, start))) {
        continue;
      }

      if (/^\d/.test(p) || /^https?:/.test(p) || p.includes("..")) {
        continue;
      }

      seen.add(p);
    }
  }

  return [...seen];
}

/**
 * Terms the user quoted that are not file names, at most {@link MAX_SEARCHES}.
 *
 * @param text - The request.
 * @returns The terms.
 */
export function quotedTerms(text: string) {
  const seen = new Set<string>();

  for (const m of text.matchAll(QUOTED)) {
    const term = (m[1] ?? m[2] ?? "").trim();

    if (term.length >= 3 && !term.includes("'") && !/^[\w./@~-]+\.[A-Za-z]{1,8}$/.test(term)) {
      seen.add(term);
    }
  }

  return [...seen].slice(0, MAX_SEARCHES);
}
