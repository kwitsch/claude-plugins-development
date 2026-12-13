import type { Engine } from "claude-code/testing";
import type { Dict } from "./world.ts";

/** What the mod sent to widget-space's `set_widget` since the last `setup`, in order (the whole call, `tool` included). */
export const widgetLog: Array<Dict> = [];

/** The names `$.tool.register` was called with since the last `setup`. */
export const toolLog: Array<unknown> = [];

/** The part of a mounted band the helpers read. */
export type Site = { find(q: { type?: string; text?: string | RegExp; key?: string }): Promise<{ props: Dict } | undefined> };

const latest = (id: string) => widgetLog.filter((w) => w["id"] === id).at(-1);

const isDict = (v: unknown): v is Dict => typeof v === "object" && v !== null;

type PartProps = { bold?: true; color?: string; dimColor?: true };

function partProps(part: Dict) {
  const props: PartProps = {};

  if (part["bold"] === true) {
    props.bold = true;
  }

  if (typeof part["color"] === "string") {
    props.color = part["color"];
  }

  if (part["dim"] === true) {
    props.dimColor = true;
  }

  return props;
}

/**
 * The toolbar as widget-space would draw jevfort's two widgets, read from what was sent last: the effort row's texts
 * and the Auto button. A press runs the button's tool as widget-space's `ui.press` hook does.
 *
 * @param $ - The test engine.
 * @returns `find`, `press` and `unmount` shaped like a mounted site.
 */
export function mountBand($: Engine) {
  return {
    find: async (q: { type?: string; text?: string | RegExp; key?: string }) => {
      if (q.type === "Button") {
        const label = latest(q.key ?? "")?.["label"];

        return label === undefined ? undefined : { props: { label } };
      }

      const parts = latest("effort")?.["parts"];
      const part = Array.isArray(parts) ? parts.filter(isDict).find((p) => (typeof q.text === "string" ? String(p["text"]) === q.text : q.text?.test(String(p["text"])) === true)) : undefined;

      return part === undefined ? undefined : { props: partProps(part) };
    },
    press: async (q: { key: string }) => {
      const press = latest(q.key)?.["press"];

      if (!isDict(press) || press["tool"] !== "mcp__jevfort__auto") {
        throw new Error(`no button ${q.key}`);
      }

      const input: Dict = isDict(press["input"]) ? press["input"] : {};

      await $.tool.call({ ...input, tool: "mcp__jevfort__auto" });
    },
    unmount: async () => {},
  };
}

/**
 * The props of the effort row's text for one level.
 *
 * @param ui - The band.
 * @param level - The effort level.
 * @returns Its props (`bold`, `color`, `dimColor`), or `undefined` when not drawn.
 */
export const levelProps = async (ui: Site, level: string) => (await ui.find({ type: "Text", text: new RegExp(`^${level} ?$`) }))?.props;

/**
 * The label of the Auto button.
 *
 * @param ui - The band.
 * @returns The label, or `undefined` when not sent.
 */
export const autoLabel = async (ui: Site) => (await ui.find({ type: "Button", key: "auto" }))?.props.label;
