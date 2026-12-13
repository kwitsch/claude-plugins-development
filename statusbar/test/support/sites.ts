import type { MountTarget } from "claude-code/testing";

type StatusSite = MountTarget<"terminal", "StatusLine">;

export const SITE: StatusSite = { plugin: "statusbar", surface: "terminal", component: "StatusLine", props: { text: "cmd", isManaged: false, isWorking: false, maxRows: 1, columns: 80 } };
export const ROOMY: StatusSite = { ...SITE, props: { ...SITE.props, maxRows: 5, columns: 200 } };
