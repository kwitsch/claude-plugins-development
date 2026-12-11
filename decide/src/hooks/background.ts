import type { On } from "claude-code";

/**
 * Background work the main conversation started and still waits on, by task id. The value says how a stale entry is
 * checked: an `agent` against `$.agent.list()`, a `task` (shell, monitor, workflow) not at all.
 */
export type Background = Map<string, "agent" | "task">;

/** The most task ids kept; past it the oldest entry goes (the turn end then acts as if that task were not running). */
export const MAX_BACKGROUND = 256;

// WARNING: the texts the engine gives the model when a call starts background work, read from `session.append` (Claude Code 2.1.345). A call whose text does not match is not tracked: the turn end then acts as before.
const LAUNCH = {
  Agent: { text: /Async agent launched successfully[^]*?agentId: (\w+)/, kind: "agent" },
  Bash: { text: /Command running in background with ID: (\w+)/, kind: "task" },
  Monitor: { text: /Monitor started \(task (\w+)/, kind: "task" },
  Workflow: { text: /Workflow launched in background\.\s*Task ID: (\w+)/, kind: "task" },
} as const satisfies Record<string, { text: RegExp; kind: "agent" | "task" }>;

const isLaunchTool = (tool: string | undefined): tool is keyof typeof LAUNCH => tool !== undefined && Object.hasOwn(LAUNCH, tool);

const STOPPED = /Successfully stopped task: (\w+)/;

const NOTIFICATION = /<task-notification>([^]*?)<\/task-notification>/g;

const NOTIFIED_ID = /<task-id>\s*(\w+)\s*<\/task-id>/;

// WARNING: a notification that ends its task carries a status, except a monitor's expiry notice (Claude Code 2.1.345: `<event>[Monitor expired after 10s with 3 events delivered. …]</event>`, no status). A monitor's ordinary event notice ends nothing.
const NOTIFIED_END = /<status>\s*\w+\s*<\/status>|<event>\s*\[Monitor expired/;

type Block = { type?: unknown; text?: unknown; content?: unknown };

const isBlock = (value: unknown): value is Block => typeof value === "object" && value !== null;

function textOf(content: unknown) {
  if (typeof content === "string") {
    return content;
  }

  return Array.isArray(content) ? content.map((part) => (isBlock(part) && typeof part.text === "string" ? part.text : "")).join("\n") : "";
}

function remember(tasks: Background, id: string, kind: "agent" | "task") {
  tasks.delete(id);

  tasks.set(id, kind);

  for (const oldest of tasks.keys()) {
    if (tasks.size <= MAX_BACKGROUND) {
      break;
    }

    tasks.delete(oldest);
  }
}

/**
 * Keeps `tasks` current from one row of the main conversation (`session.append`, doors `tool-result`, `queue` and
 * `delivery`): a tool result that says it started background work adds its task id, a `TaskStop` result and a task
 * notification that ends a task remove it. A notification counts only from the engine (a typed prompt that looks
 * like one does not).
 *
 * @param tasks - The tracked task ids, changed in place.
 * @param origin - Who caused the row.
 * @param origin.kind - `tool` for a tool result, `engine` or `task-notification` for a notification.
 * @param origin.tool - The tool a `tool` row answers.
 * @param content - The row's blocks.
 */
export function trackBackground(tasks: Background, origin: { kind: string; tool?: string }, content: ReadonlyArray<unknown>) {
  for (const block of content) {
    if (!isBlock(block)) {
      continue;
    }

    if (block.type === "tool_result" && origin.kind === "tool") {
      const text = textOf(block.content);
      const launch = isLaunchTool(origin.tool) ? LAUNCH[origin.tool] : undefined;
      const started = launch?.text.exec(text)?.[1];

      if (launch !== undefined && started !== undefined) {
        remember(tasks, started, launch.kind);
      }

      const stopped = origin.tool === "TaskStop" ? STOPPED.exec(text)?.[1] : undefined;

      if (stopped !== undefined) {
        tasks.delete(stopped);
      }
    } else if (block.type === "text" && (origin.kind === "engine" || origin.kind === "task-notification")) {
      for (const note of textOf(block.text).matchAll(NOTIFICATION)) {
        const id = NOTIFIED_ID.exec(note[1] ?? "")?.[1];

        if (id !== undefined && NOTIFIED_END.test(note[1] ?? "")) {
          tasks.delete(id);
        }
      }
    }
  }
}

/**
 * Drops every tracked agent that `$.agent.list()` no longer shows as live (an agent stopped without a notification
 * leaves no other trace). Shells, monitors and workflows stay: nothing lists them.
 *
 * @param tasks - The tracked task ids, changed in place.
 * @param listed - What `$.agent.list()` answered; `undefined` (the call failed) drops nothing.
 */
export function dropEndedAgents(tasks: Background, listed: ReadonlyArray<{ id: string; status: string }> | undefined) {
  if (listed === undefined) {
    return;
  }

  const live = new Set<string>();

  for (const agent of listed) {
    if (["pending", "running", "waiting"].includes(agent.status)) {
      live.add(agent.id);
    }
  }

  for (const [id, kind] of tasks) {
    if (kind === "agent" && !live.has(id)) {
      tasks.delete(id);
    }
  }
}

/**
 * Registers the hook that follows the main conversation's rows. It uses no `$`, so it lives here and not in the
 * module that holds every `$` call.
 *
 * @param on - The engine's hook registrar.
 * @param tasks - The current tracked task ids (read at each row: the memory resets replace the map).
 */
export function watchBackground(on: On, tasks: () => Background) {
  on("session.append", { door: ["tool-result", "queue", "delivery"] }, function onAppend(_$, e, next) {
    if (e.agentId === undefined) {
      trackBackground(tasks(), e.origin, e.message.content);
    }

    return next(e);
  });
}
