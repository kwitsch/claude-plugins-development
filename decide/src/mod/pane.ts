import { printable, utf8Bytes } from "./text/chars.js";

/** The id of decide's side pane (`$.ui.open`, the `ui.render` matcher). */
export const PANE_ID = "decide-file";

/** The largest markdown file the pane opens, in bytes. */
export const PANE_MAX_BYTES = 1_048_576;

/** The line that closes a pane text cut to the drawing cap. */
export const CUT_NOTE = "… (cut, open the file for the rest)";

const PANE_DRAW_MAX = 100_000;

const SEPARATOR = /[\\/]/;

/**
 * The markdown the pane draws: line endings made LF, control characters other than tab and newline dropped (the
 * engine draws only those two), and cut to `max` code points with a closing `CUT_NOTE` line.
 *
 * @param text - The file's text.
 * @param max - The drawing cap in code points.
 * @returns The text to draw.
 */
export function paneMarkdown(text: string, max: number) {
  const points = Array.from(printable(text.replaceAll(/\r\n?/g, "\n"), true));

  if (points.length <= max) {
    return points.join("");
  }

  const keep = Math.max(0, max - Array.from(CUT_NOTE).length - 2);

  return `${points.slice(0, keep).join("")}\n\n${CUT_NOTE}`;
}

/** The file access `loadPaneFile` needs (`$.fs.stat`, `$.fs.read`). */
export type PaneFs = {
  stat(path: string): Promise<{ isLink: boolean; kind: string; size: number }>;
  read(path: string, options: { length: number }): Promise<string>;
};

/**
 * Loads a markdown file for the side pane: a regular file, not a link, at most `PANE_MAX_BYTES`; the read is bounded
 * too, and a text past the cap is refused (the file grew or was replaced after the stat). The pane title is the
 * file's last path segment without control characters (the engine refuses them in a title).
 *
 * @param fs - The file access.
 * @param path - The file's path.
 * @returns The text to draw (`paneMarkdown`) and the pane title, or undefined.
 */
export async function loadPaneFile(fs: PaneFs, path: string) {
  const st = await fs.stat(path);

  if (st.isLink || st.kind !== "file" || st.size > PANE_MAX_BYTES) {
    return undefined;
  }

  const text = await fs.read(path, { length: PANE_MAX_BYTES + 1 });

  return utf8Bytes(text) > PANE_MAX_BYTES ? undefined : { text: paneMarkdown(text, PANE_DRAW_MAX), title: printable(path.split(SEPARATOR).at(-1) ?? path, false) };
}
