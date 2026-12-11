import type { MountTarget } from "claude-code/testing";

type StatusSite = MountTarget<"terminal", "StatusLine">;

type SizePart = { maxRows?: number; columns?: number };

export const SITE: StatusSite = { plugin: "statusbar", surface: "terminal", component: "StatusLine", props: { text: "cmd", isManaged: false, isWorking: false, maxRows: 1, columns: 80 } };
export const BOXED: StatusSite = { ...SITE, props: { ...SITE.props, maxRows: 5, columns: 200 } };

/**
 * A StatusLine site with the given size; a size that leaves out a figure is a props bag the types forbid (the engine
 * always sends both), so it goes through JSON to reach the mod's guard.
 *
 * @param part - The `maxRows` and `columns` the engine reports; a missing key stays missing.
 * @returns The site to mount.
 */
export function sized(part: SizePart): StatusSite {
  const { maxRows, columns } = part;

  if (maxRows !== undefined && columns !== undefined) {
    return { ...SITE, props: { ...SITE.props, maxRows, columns } };
  }

  // WARNING: the types require both sizes; a missing one is built through JSON on purpose
  const { text, isManaged, isWorking } = SITE.props;
  const bag = JSON.stringify({ text, isManaged, isWorking, ...part });

  return { ...SITE, props: JSON.parse(bag) };
}

/**
 * A PromptHint site.
 *
 * @param isDraft - Whether the prompt holds a draft.
 * @param isWorking - Whether a turn is running.
 * @param surface - The surface it is drawn on.
 * @returns The site to mount.
 */
export const hintSite = (isDraft: boolean, isWorking: boolean, surface: "terminal" | "desktop"): MountTarget<"terminal" | "desktop", "PromptHint"> => ({
  plugin: "statusbar",
  component: "PromptHint",
  props: { isDraft, isWorking, hint: "auto mode on (shift+tab to cycle)" },
  surface,
});
