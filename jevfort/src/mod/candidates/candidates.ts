import type { JsonValue, ToolUseSummary } from "claude-code";
import { head, text } from "../context/context.js";

/** One action Jev may take. */
export type Candidate = {
  /** Option key shown to Jev, e.g. `read src/app.ts` or `run npm test`. */
  key: string;
  /** What the action does, for Jev. */
  description: string;
  /** The tool that carries it out. */
  tool: "Read" | "Bash" | "Skill" | "ToolSearch";
  /** The tool input. */
  input: Record<string, JsonValue>;
};

/** How many file reads a turn may be offered. */
export const MAX_READS = 8;
/** How many mentioned paths one candidate build may stat that the turn has not statted yet (missing paths do not count towards {@link MAX_READS}). */
export const MAX_STATS = 16;

/** A tool call, for comparison. */
type Call = Pick<ToolUseSummary, "tool" | "input">;

/**
 * Whether two calls are the same action, by the argument that matters per tool.
 *
 * @param a - One call.
 * @param b - The other.
 * @returns Whether they are the same.
 */
export function sameCall(a: Call, b: Call) {
  if (a.tool !== b.tool) {
    return false;
  }

  if (a.tool === "Read") {
    return a.input.file_path === b.input.file_path;
  }

  if (a.tool === "Bash") {
    return text(a.input.command).trim() === text(b.input.command).trim();
  }

  if (a.tool === "Skill") {
    return a.input.skill === b.input.skill;
  }

  if (a.tool === "ToolSearch") {
    return a.input.query === b.input.query;
  }

  return false;
}

/**
 * A Bash candidate.
 *
 * @param command - The command to run.
 * @param description - What it shows.
 * @returns The candidate.
 */
// oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
export const bash = (command: string, description: string): Candidate => ({
  key: `run ${command}`,
  description,
  tool: "Bash",
  input: { command, description },
});

/**
 * A script or description cut to 80 characters for an option description.
 *
 * @param s - The text.
 * @returns The clipped text.
 */
export const clipScript = (s: string) => (s.length > 80 ? `${head(s, 80)}…` : s);
