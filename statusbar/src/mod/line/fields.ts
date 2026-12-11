import type { Field, FieldColor, LineInput } from "./types.ts";
import { lastSep, stripSep } from "./path.ts";

const RED = "\u001b[0;31m";
const GREEN = "\u001b[0;32m";
const YELLOW = "\u001b[0;33m";
const RESET = "\u001b[0m";
const CODES: Record<FieldColor, string> = { red: RED, yellow: YELLOW, green: GREEN };
const FOLDER = "\u{1F4C2}";
const BRANCH = "\u{2387}";
const TREE = "\u{1F333}";
const CONTEXT = "\u{1F5C3}\u{FE0F}";
const FIVE_HOUR = "\u{1F554}";
const SEVEN_DAY = "\u{1F5D3}\u{FE0F}";

function roundHalfEven(x: number) {
  const f = Math.floor(x);
  const d = x - f;
  const r = d > 0.5 ? f + 1 : d < 0.5 ? f : f % 2 === 0 ? f : f + 1;

  return r === 0 ? 0 : r;
}

function paint(color: string | undefined, text: string) {
  return color === undefined ? text : `${color}${text}${RESET}`;
}

function finite(v: number | undefined) {
  return v !== undefined && Number.isFinite(v) ? v : undefined;
}

function quota(glyph: string, value: number | undefined) {
  const v = finite(value);

  if (v === undefined) {
    return { text: `${glyph} 0%` };
  }

  const p = roundHalfEven(v);

  const color: FieldColor = p >= 90 ? "red" : p >= 80 ? "yellow" : "green";

  return { text: `${glyph} ${p}%`, color };
}

/**
 * The fields of the line `statusline-command.sh` prints, in order: folder (red outside git), branch, context %,
 * 5-hour % and 7-day %. Three deliberate divergences from the script: inside git the folder is the last part of the
 * main checkout's directory (`root`), a linked worktree prefixes the branch with 🌳, and the 7-day field is always
 * present (`0%` without a figure). A field without a color has no `color` key.
 *
 * @param input - What the line is built from.
 * @returns Each field's text (no escapes) and color.
 */
export function statusFields(input: LineInput) {
  const base = input.isGit && input.root ? input.root : input.cwd;
  const trimmed = stripSep(base);
  const folder = trimmed.slice(lastSep(trimmed) + 1) || base;
  const fields: Array<Field> = [{ text: `${FOLDER} ${folder}`, ...(!input.isGit && { color: "red" as const }) }];

  if (input.isGit && input.branch !== "") {
    fields.push({ text: `${input.worktree ? `${TREE} ` : ""}${BRANCH} ${input.branch}` });
  }

  const context = finite(input.context);

  if (context === undefined) {
    fields.push({ text: `${CONTEXT} 0%` });
  } else {
    const p = roundHalfEven(context);

    fields.push({ text: `${CONTEXT} ${p}%`, color: p <= 60 ? "green" : p <= 80 ? "yellow" : "red" });
  }

  fields.push(quota(FIVE_HOUR, input.fiveHour), quota(SEVEN_DAY, input.sevenDay));

  return fields;
}

/**
 * The line `statusline-command.sh` prints, without its trailing newline: the text form of `statusFields`, each
 * field painted in its ANSI color and joined with `" | "`.
 *
 * @param input - What the line is built from.
 * @returns The ANSI line.
 */
export function statusLine(input: LineInput) {
  return statusFields(input).map((f) => paint(f.color === undefined ? undefined : CODES[f.color], f.text)).join(" | ");
}

function width(text: string) {
  let n = 0;

  for (const ch of text) {
    n += (ch.codePointAt(0) ?? 0) >= 0x11_00 ? 2 : 1;
  }

  return n;
}

/**
 * The columns a row of bordered boxes needs: each text's width plus 2 border columns per box (a spacer adds 0).
 * Over-estimates: every code point from U+1100 up (CJK, Hangul, full-width forms, emoji, variation selectors, `⎇`) counts as 2 columns, so the guard never lets a wide folder or branch name wrap; narrow symbols above U+1100 only switch to the text line a few columns early.
 *
 * @param texts - The texts of the boxes, without escapes.
 * @returns The columns the row needs.
 */
export function boxesWidth(texts: ReadonlyArray<string>) {
  let sum = 0;

  for (const text of texts) {
    sum += width(text) + 2;
  }

  return sum;
}
