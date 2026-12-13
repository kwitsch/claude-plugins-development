import type { WidgetPart } from "../registry/registry.js";
import { lastSep, stripSep } from "./path.js";
import type { StatusInput } from "./types.js";

const FOLDER = "\u{1F4C2}";
const BRANCH = "\u{2387}";
const TREE = "\u{1F333}";
const DISK = "\u{1F4BE}";
const CONTEXT = "\u{1F5C3}\u{FE0F}";
const FIVE_HOUR = "\u{1F554}";
const SEVEN_DAY = "\u{1F5D3}\u{FE0F}";

function roundHalfEven(x: number) {
  const f = Math.floor(x);
  const d = x - f;
  const r = d > 0.5 ? f + 1 : d < 0.5 ? f : f % 2 === 0 ? f : f + 1;

  return r === 0 ? 0 : r;
}

function finite(v: number | undefined) {
  return v !== undefined && Number.isFinite(v) ? v : undefined;
}

const widget = (id: string, title: string, parts: Array<WidgetPart>) => ({ plugin: "widget-space", id, title, category: "statusbar" as const, kind: "statustext" as const, parts });

function quota(id: string, title: string, glyph: string, value: number | undefined) {
  const v = finite(value);

  if (v === undefined) {
    return widget(id, title, [{ text: `${glyph} 0%` }]);
  }

  const p = roundHalfEven(v);

  return widget(id, title, [{ text: `${glyph} ${p}%`, color: p >= 90 ? "red" : p >= 80 ? "yellow" : "green" }]);
}

function fill(value: number | undefined) {
  const v = finite(value);

  if (v === undefined) {
    return widget("context", "Context", [{ text: `${CONTEXT} 0%` }]);
  }

  const p = roundHalfEven(v);

  return widget("context", "Context", [{ text: `${CONTEXT} ${p}%`, color: p <= 60 ? "green" : p <= 80 ? "yellow" : "red" }]);
}

/**
 * The built-in context widget of the infobar: `💾 n%`, rounded like the statusbar's context widget, `0%` without a
 * figure. The infobar is plain text, so it has no color.
 *
 * @param context - Context fill, 0-100.
 * @returns The widget, owned by `widget-space`.
 */
export function contextInfo(context: number | undefined) {
  const v = finite(context);

  return { plugin: "widget-space", id: "context-info", title: "Context (infobar)", category: "infobar" as const, kind: "infotext" as const, text: `${DISK} ${v === undefined ? 0 : roundHalfEven(v)}%` };
}

/**
 * The built-in statusbar widgets, ported from the repo's `statusbar` plugin without its CodeRabbit segment: the folder
 * (the main checkout's name inside git, red outside it), the branch (🌳 for a linked worktree; no parts outside git),
 * the context fill (green up to 60 %, yellow up to 80 %, else red), and the 5-hour and 7-day quota (green below 80 %,
 * yellow from 80 %, red from 90 %; `0%` without a figure). Percentages round half to even.
 *
 * @param input - What the widgets are built from.
 * @returns The five widgets in display order, owned by `widget-space`.
 */
export function statusWidgets(input: StatusInput) {
  const base = input.isGit && input.root ? input.root : input.cwd;
  const trimmed = stripSep(base);
  const name = trimmed.slice(lastSep(trimmed) + 1) || base;
  const folder = widget("folder", "Folder", [{ text: `${FOLDER} ${name}`, ...(!input.isGit && { color: "red" as const }) }]);
  const branch = widget("branch", "Branch", input.isGit && input.branch !== "" ? [{ text: `${input.worktree ? `${TREE} ` : ""}${BRANCH} ${input.branch}` }] : []);

  return [folder, branch, fill(input.context), quota("five-hour", "5-hour quota", FIVE_HOUR, input.fiveHour), quota("seven-day", "7-day quota", SEVEN_DAY, input.sevenDay)];
}
