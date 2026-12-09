/** The longest task text taken (characters); longer input is refused. */
export const MAX_TASK_CHARS = 20_000;

/** The most subsystem lines taken. */
export const MAX_SUBSYSTEMS = 8;

/** The longest subsystem line taken (characters). */
export const MAX_SUBSYSTEM_CHARS = 300;

function buildState(task: string, subsystems: ReadonlyArray<string>) {
  return [task.trim(), ...subsystems.map((s) => s.trim())].join("\n");
}

type TaskInput = { task?: unknown; subsystems?: unknown };

function isTaskInput(value: unknown): value is TaskInput {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Checks the tool input and builds the state.
 *
 * @param input - The `tool.call` event (task, optional subsystems).
 * @returns The state, or the reason the input is refused.
 */
export function parseInput(input: unknown) {
  if (!isTaskInput(input)) {
    return { error: "task must be a non-blank string" };
  }

  const task = input["task"];

  if (typeof task !== "string" || task.trim() === "") {
    return { error: "task must be a non-blank string" };
  }

  if (task.length > MAX_TASK_CHARS) {
    return { error: `task is longer than ${MAX_TASK_CHARS} characters` };
  }

  const subs = input["subsystems"];
  const list = subs === undefined ? [] : subs;

  if (!isNonBlankStrings(list) || list.length > MAX_SUBSYSTEMS) {
    return { error: `subsystems must be at most ${MAX_SUBSYSTEMS} non-blank strings` };
  }

  return buildState(task, list.map((s) => Array.from(s).slice(0, MAX_SUBSYSTEM_CHARS).join("")));
}

const isNonBlankStrings = (value: unknown): value is Array<string> => Array.isArray(value) && value.every((s) => typeof s === "string" && s.trim() !== "");
