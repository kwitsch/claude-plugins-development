import type { RenderElement } from "claude-code";
import type { MountTarget } from "claude-code/testing";
import type { Dict } from "./world.ts";

/** The band above the prompt as the terminal raises it (`ui.render`, component `AbovePrompt`). */
export const BAND: MountTarget<"terminal", "AbovePrompt"> = { plugin: "jevfort", component: "AbovePrompt", props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns: 80, scroll: { offset: 0, bodyRows: 10 }, view: {} }, surface: "terminal" };
/** What a hook beneath jevfort draws in the band: seen when jevfort passes. */
export const BENEATH = { type: "Text", props: {}, children: ["beneath"] } satisfies RenderElement;

/** The part of a mounted site the band helpers read. */
export type Site = { find(q: { type?: string; text?: string | RegExp; key?: string }): Promise<{ props: Dict } | undefined> };

/**
 * The props of the band's Text for one effort level.
 *
 * @param ui - The mounted band.
 * @param level - The effort level.
 * @returns Its props (`bold`, `color`, `dimColor`), or `undefined` when not drawn.
 */
export const levelProps = async (ui: Site, level: string) => (await ui.find({ type: "Text", text: new RegExp(`^${level} $`) }))?.props;

/**
 * The label of the band's Auto button.
 *
 * @param ui - The mounted band.
 * @returns The label, or `undefined` when not drawn.
 */
export const autoLabel = async (ui: Site) => (await ui.find({ type: "Button", key: "auto" }))?.props.label;
