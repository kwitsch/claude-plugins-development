import { describe, expect, test } from "vitest";
import { dropEndedAgents, MAX_BACKGROUND, trackBackground } from "./background.js";
import type { Background } from "./background.js";

const tool = (name: string) => ({ kind: "tool", tool: name });

const result = (text: string) => [{ type: "tool_result", tool_use_id: "toolu_1", content: text }];

const note = (id: string, status?: string) => [{ type: "text", text: `<task-notification>\n<task-id>${id}</task-id>\n${status === undefined ? "<event>tick</event>" : `<status>${status}</status>`}\n</task-notification>` }];

const LAUNCHES = [
  ["Bash", "Command running in background with ID: bkhnpa3n0. Output is being written to: /tmp/x.output.", "bkhnpa3n0", "task"],
  ["Monitor", "Monitor started (task bqlqi6fu0, expires in 1m unless the source ends first).", "bqlqi6fu0", "task"],
  ["Workflow", "Workflow launched in background. Task ID: wrh6i2a01\nSummary: sleep", "wrh6i2a01", "task"],
  ["Agent", "Async agent launched successfully. (This tool result is internal metadata)\nagentId: a6a7a5da69f76fc21 (internal ID)", "a6a7a5da69f76fc21", "agent"],
] as const;

describe("trackBackground", () => {
  for (const [name, text, id, kind] of LAUNCHES) {
    test(`a ${name} result that started background work is tracked`, () => {
      const tasks: Background = new Map();

      trackBackground(tasks, tool(name), result(text));

      expect([...tasks]).toEqual([[id, kind]]);
    });
  }

  test("the Agent result is read from a list of text parts too", () => {
    const tasks: Background = new Map();

    trackBackground(tasks, tool("Agent"), [{ type: "tool_result", content: [{ type: "text", text: LAUNCHES[3][1] }] }]);

    expect([...tasks.keys()]).toEqual(["a6a7a5da69f76fc21"]);
  });

  test("a foreground result, a launch text from another tool and an unknown tool are not tracked", () => {
    const tasks: Background = new Map();

    trackBackground(tasks, tool("Bash"), result("(Bash completed with no output)"));

    trackBackground(tasks, tool("Read"), result(LAUNCHES[0][1]));

    trackBackground(tasks, { kind: "model" }, result(LAUNCHES[0][1]));

    expect(tasks.size).toBe(0);
  });

  test("a notification that ends a task removes it; a monitor's event notice does not", () => {
    const tasks: Background = new Map([["m1", "task"]]);

    trackBackground(tasks, { kind: "engine" }, note("m1"));

    expect([...tasks.keys()]).toEqual(["m1"]);

    trackBackground(tasks, { kind: "task-notification" }, note("m1", "completed"));

    expect(tasks.size).toBe(0);
  });

  test("a monitor's expiry notice, which carries no status, ends the task", () => {
    const tasks: Background = new Map([["m1", "task"]]);
    const expired = [{ type: "text", text: "<task-notification>\n<task-id>m1</task-id>\n<summary>Monitor event: \"endless\"</summary>\n<event>[Monitor expired after 10s with 3 events delivered. Re-arm it if you still need the watch.]</event>\n</task-notification>" }];

    trackBackground(tasks, { kind: "engine" }, expired);

    expect(tasks.size).toBe(0);
  });

  test("a notification-looking prompt from the user or a tool result does not end a task", () => {
    const tasks: Background = new Map([["m1", "task"]]);

    trackBackground(tasks, { kind: "composer" }, note("m1", "completed"));

    trackBackground(tasks, tool("Read"), note("m1", "completed"));

    expect(tasks.size).toBe(1);
  });

  test("a notification delivered wrapped in a system reminder still ends the task", () => {
    const tasks: Background = new Map([["b1", "task"]]);
    const wrapped = [{ type: "text", text: `<system-reminder>\nbackground event\n${note("b1", "failed")[0]?.text}\n</system-reminder>` }];

    trackBackground(tasks, { kind: "task-notification" }, wrapped);

    expect(tasks.size).toBe(0);
  });

  test("TaskStop removes the stopped task", () => {
    const tasks: Background = new Map([["m1", "task"]]);

    trackBackground(tasks, tool("TaskStop"), result("Successfully stopped task: m1 (while true; do sleep 4; done)"));

    expect(tasks.size).toBe(0);
  });

  test(`at most ${MAX_BACKGROUND} ids are kept, the oldest go first`, () => {
    const tasks: Background = new Map();

    for (let i = 0; i <= MAX_BACKGROUND; i++) {
      trackBackground(tasks, tool("Bash"), result(`Command running in background with ID: b${i}.`));
    }

    expect(tasks.size).toBe(MAX_BACKGROUND);
    expect(tasks.has("b0")).toBe(false);
    expect(tasks.has(`b${MAX_BACKGROUND}`)).toBe(true);
  });

  test("odd blocks do not throw", () => {
    const tasks: Background = new Map();

    trackBackground(tasks, tool("Bash"), [null, 3, "x", { type: "tool_result" }, { type: "tool_result", content: [null, 5] }, { type: "text" }]);

    trackBackground(tasks, { kind: "engine" }, [{ type: "text", text: 5 }]);

    expect(tasks.size).toBe(0);
  });
});

const fourTasks = (): Background =>
  new Map([
    ["a1", "agent"],
    ["a2", "agent"],
    ["a3", "agent"],
    ["w1", "task"],
  ]);

describe("dropEndedAgents", () => {
  test("keeps live agents (running, pending, waiting), drops the ones gone or ended, never touches other tasks", () => {
    const t = fourTasks();

    dropEndedAgents(t, [
      { id: "a1", status: "running" },
      { id: "a2", status: "completed" },
    ]);

    expect([...t.keys()]).toEqual(["a1", "w1"]);

    dropEndedAgents(t, [{ id: "a1", status: "waiting" }]);

    expect([...t.keys()]).toEqual(["a1", "w1"]);
  });

  test("a failed listing drops nothing", () => {
    const t = fourTasks();

    dropEndedAgents(t, undefined);

    expect(t.size).toBe(4);
  });
});
