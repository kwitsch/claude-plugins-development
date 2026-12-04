/**
 * The pure part of the `check-file` tool: input check and lens-line parsing.
 *
 * @remarks
 * No `$` and no `import()`: only `register.ts` uses the engine; this file is inlined into `plugin/hooks/register.js`.
 *
 * @packageDocumentation
 */

/** The size cap (bytes): a file whose stat size is larger than this is never read for lenses; `lenses: true` is denied. */
export const MAX_READ_BYTES = 8 * 1024 * 1024;

/** At most this many entries per lens list; the rest are dropped. */
export const MAX_LENSES = 64;

/** Each lens name is cut to this many code points: file-derived text is capped before it goes into a result. */
export const MAX_LENS_NAME_CHARS = 200;

/** What `check-file` answers for one path. */
export type FileCheck = {
  /** Whether the path exists. */
  exists: boolean;
  /** The file's stat size in bytes; 0 when missing. */
  bytes: number;
  /** The names of the `## Lens: <name>` lines, in file order (empty without `lenses: true`). */
  lensHeaders: Array<string>;
  /** The names of the `_End of lens: <name>_` lines, in file order (empty without `lenses: true`). */
  lensFooters: Array<string>;
};

/** The prefix of a lens header line. */
const HEADER = "## Lens: ";

/** The prefix of a lens footer line (the line also ends with `_`). */
const FOOTER = "_End of lens: ";

/** An absolute POSIX path or a Windows drive path. */
const ABSOLUTE = /^\/|^[A-Za-z]:[\\/]/;

/**
 * Checks the tool input.
 *
 * @param input - The `tool.call` event, read as the tool input (`path`, optional `lenses`).
 * @returns The absolute path and whether to list lenses (absent means false), or the error.
 */
export function parseCheckInput(input: Record<string, unknown>): { path: string; lenses: boolean } | { error: string } {
  const path = input["path"];

  if (typeof path !== "string" || !ABSOLUTE.test(path)) {
    return { error: "path must be an absolute path" };
  }

  const lenses = input["lenses"];

  if (lenses !== undefined && typeof lenses !== "boolean") {
    return { error: "lenses must be a boolean" };
  }

  return { path, lenses: lenses === true };
}

/**
 * Cuts a name to {@link MAX_LENS_NAME_CHARS} code points (never inside a surrogate pair); the string is first sliced to
 * twice that many UTF-16 units so a huge line is not split into code points (the first 200 code points end within that edge).
 *
 * @param s - The name.
 * @returns The cut name.
 */
const cut = (s: string): string => Array.from(s.slice(0, 2 * MAX_LENS_NAME_CHARS)).slice(0, MAX_LENS_NAME_CHARS).join("");

/**
 * Lists the lens header and footer names of a text.
 *
 * @param text - The file text (LF or CRLF lines).
 * @returns The header names and the footer names (exactly one final `_` dropped), in file order, each cut to {@link MAX_LENS_NAME_CHARS} code points and each list to {@link MAX_LENSES} entries.
 */
export function lensLines(text: string): { lensHeaders: Array<string>; lensFooters: Array<string> } {
  const lensHeaders: Array<string> = [];
  const lensFooters: Array<string> = [];

  for (const raw of text.split("\n")) {
    const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;

    if (line.startsWith(HEADER)) {
      lensHeaders.push(cut(line.slice(HEADER.length)));
    } else if (line.startsWith(FOOTER) && line.endsWith("_") && line.length > FOOTER.length) {
      lensFooters.push(cut(line.slice(FOOTER.length, -1)));
    }
  }

  return { lensHeaders: lensHeaders.slice(0, MAX_LENSES), lensFooters: lensFooters.slice(0, MAX_LENSES) };
}
