import type { MountTarget } from "claude-code/testing";

type StatusSite = MountTarget<"terminal", "StatusLine">;

export const SITE: StatusSite = { plugin: "statusbar", surface: "terminal", component: "StatusLine", props: { text: "cmd", isManaged: false, isWorking: false, maxRows: 1, columns: 80 } };
export const ROOMY: StatusSite = { ...SITE, props: { ...SITE.props, maxRows: 5, columns: 200 } };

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
