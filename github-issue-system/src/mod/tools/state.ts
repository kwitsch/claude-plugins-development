/** What the orchestrator knows of the command line tools it depends on. */
export type ToolState = {
  gh: "unknown" | "ok" | "down";
  ghDetail: string;
  copilot: "unknown" | "missing" | "ok" | "limited" | "failing";
  copilotUntil: number;
};

/** The reviewer a review runs with. */
export type Reviewer = "copilot" | "claude";

/**
 * A tool state before the first probe.
 *
 * @returns The state.
 */
export function freshTools() {
  const t: ToolState = { gh: "unknown", ghDetail: "", copilot: "unknown", copilotUntil: 0 };

  return t;
}

/**
 * The reviewer to use now: Copilot while it works or after its pause, else `claude -p`.
 *
 * @param t - The tool state.
 * @param now - The time.
 * @returns The reviewer.
 */
export function reviewerOf(t: ToolState, now: number) {
  if (t.copilot === "ok" || ((t.copilot === "limited" || t.copilot === "failing") && now >= t.copilotUntil)) {
    return "copilot" as const;
  }

  return "claude" as const;
}

const clock = (ms: number) => new Date(ms).toISOString().slice(11, 16);

const copilotText = (t: ToolState, now: number) => {
  if (t.copilot === "missing") {
    return "not installed";
  }

  if (t.copilot === "limited" || t.copilot === "failing") {
    return now >= t.copilotUntil ? "retrying" : `${t.copilot === "limited" ? "usage limit" : "failing"} until ${clock(t.copilotUntil)}`;
  }

  return t.copilot === "ok" ? "available" : "not checked";
};

/**
 * The tool line of the pane and the status answer: gh, Copilot and the reviewer in use.
 *
 * @param t - The tool state.
 * @param now - The time.
 * @returns For example `gh: available · copilot: usage limit until 14:05 · reviewer: claude`.
 */
export function toolsLine(t: ToolState, now: number) {
  const gh = t.gh === "ok" ? "available" : t.gh === "down" ? `unavailable${t.ghDetail === "" ? "" : ` (${t.ghDetail})`}` : "not checked";

  return `gh: ${gh} · copilot: ${copilotText(t, now)} · reviewer: ${reviewerOf(t, now)}`;
}
