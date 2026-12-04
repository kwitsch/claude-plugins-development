/** One diff hunk: `a[aStart, aEnd)` was replaced by `b[bStart, bEnd)`; half-open line indices. */
type Hunk = {
  /** First replaced line in `a`. */
  aStart: number;
  /** First line in `a` after the replaced lines. */
  aEnd: number;
  /** First inserted line in `b`. */
  bStart: number;
  /** First line in `b` after the inserted lines. */
  bEnd: number;
};

/**
 * Apply an Edit exactly as Claude Code's Edit tool would.
 *
 * @param current - File content before the edit.
 * @param oldStr - `old_string`.
 * @param newStr - `new_string`.
 * @param replaceAll - `replace_all`.
 * @returns The edited content, or `null` when `oldStr` is empty, not found, or (without `replaceAll`) not
 * unique.
 */
export function applyEdit(
  current: string,
  oldStr: string,
  newStr: string,
  replaceAll: boolean,
) {
  if (oldStr === "") {
    return null;
  }

  if (replaceAll) {
    return current.includes(oldStr) ? current.split(oldStr).join(newStr) : null;
  }

  const idx = current.indexOf(oldStr);

  if (idx === -1) {
    return null;
  }

  if (current.indexOf(oldStr, idx + oldStr.length) !== -1) {
    return null;
  }

  return current.slice(0, idx) + newStr + current.slice(idx + oldStr.length);
}

/**
 * LCS line diff.
 *
 * @remarks
 * shortcut: O(n·m) memory on the lines between the common prefix and suffix; fine for source files, upgrade
 * to Myers if a \>20k-line file shows up.
 *
 * @param a - Original lines.
 * @param b - New lines.
 * @returns Ordered, non-overlapping hunks separated by at least one common line. Throws when the changed
 * middle exceeds 25M line pairs (the caller fails open instead of producing a near whole-file edit).
 */
export function lineDiff(a: Array<string>, b: Array<string>): Array<Hunk> {
  let pre = 0;

  while (pre < a.length && pre < b.length && a[pre] === b[pre]) {
    pre++;
  }

  let suf = 0;

  while (
    suf < a.length - pre
    && suf < b.length - pre
    && a[a.length - 1 - suf] === b[b.length - 1 - suf]
  ) {
    suf++;
  }

  if (pre > 0 || suf > 0) {
    return lineDiff(
      a.slice(pre, a.length - suf),
      b.slice(pre, b.length - suf),
    ).map((h) => ({
      aStart: h.aStart + pre,
      aEnd: h.aEnd + pre,
      bStart: h.bStart + pre,
      bEnd: h.bEnd + pre,
    }));
  }

  if (a.length * b.length > 25_000_000) {
    throw new Error("diff too large");
  }

  const n = a.length;
  const m = b.length;
  const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));

  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      L[i][j] = a[i] === b[j]
        ? L[i + 1][j + 1] + 1
        : Math.max(L[i + 1][j], L[i][j + 1]);
    }
  }

  const hunks: Array<Hunk> = [];
  let cur: Hunk | null = null;
  let i = 0;
  let j = 0;

  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) {
      if (cur) {
        hunks.push(cur);
      }

      cur = null;

      i++;

      j++;

      continue;
    }

    cur ??= { aStart: i, aEnd: i, bStart: j, bEnd: j };

    if (j < m && (i === n || L[i][j + 1] >= L[i + 1][j])) {
      cur.bEnd = ++j;
    } else {
      cur.aEnd = ++i;
    }
  }

  if (cur) {
    hunks.push(cur);
  }

  return hunks;
}

const splitLines = (t: string) => t.match(/[^\n]*\n|[^\n]+/g) ?? [];

const joinLines = (lines: Array<string>, x: number, y: number) => lines.slice(x, y).join("");

/**
 * Reduce a whole-file reformat to the part that touches the edit.
 *
 * @remarks
 * Keeps only the hunks of `diff(original, formatted)` that intersect or touch an edited line range, then
 * widens the kept span by common lines (alternating, upward first) until its original text occurs exactly
 * once in `original`. After 1000 single-line widening steps it jumps to the widest span available at once.
 *
 * @param original - File content before the edit (on disk).
 * @param formatted - Edited and formatted content.
 * @param editLines - Inclusive `[start, end]` line indices in `original` covered by the edit.
 * @returns One Edit whose `oldString` is verbatim, unique `original` text, or `null` when nothing is kept or
 * no unique `oldString` exists.
 */
export function trimToEdit(
  original: string,
  formatted: string,
  editLines: Array<[number, number]>,
) {
  const a = splitLines(original);
  const b = splitLines(formatted);
  const hunks = lineDiff(a, b);
  const kept: Array<number> = [];

  hunks.forEach((h, k) => {
    if (editLines.some(([s, e]) => h.aStart <= e + 1 && h.aEnd >= s)) {
      kept.push(k);
    }
  });

  if (kept.length === 0) {
    return null;
  }

  const first = kept[0];
  const last = kept.at(-1) ?? first;
  let aA = hunks[first].aStart;
  let bA = hunks[first].bStart;
  let aB = hunks[last].aEnd;
  let bB = hunks[last].bEnd;
  const lo = hunks[first - 1]?.aEnd ?? 0;
  const hi = hunks[last + 1]?.aStart ?? a.length;
  let steps = 0;

  for (let up = true;; up = !up) {
    if (++steps === 1001) {
      bA -= aA - lo;

      aA = lo;

      bB += hi - aB;

      aB = hi;
    }

    const oldString = joinLines(a, aA, aB);
    const i = original.indexOf(oldString);

    if (
      oldString !== ""
      && i !== -1
      && original.indexOf(oldString, i + 1) === -1
    ) {
      const newString = joinLines(b, bA, bB);

      return oldString === newString ? null : { oldString, newString };
    }

    if (up && aA > lo) {
      aA--;

      bA--;
    } else if (aB < hi) {
      aB++;

      bB++;
    } else if (aA > lo) {
      aA--;

      bA--;
    } else {
      return null;
    }
  }
}

export const changed = (F: string | null, input: string) => F === null || F === input || (F === "" && input !== "") ? null : F;
