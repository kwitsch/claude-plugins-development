import { describe, expect, it } from "vitest";
import type { JsonObject } from "./json.js";
import { pressWidget } from "./press.js";
import type { PressIo } from "./press.js";
import { refOf } from "./registry.js";
import type { Widget } from "./registry.js";

type Checkbox = Extract<Widget, { kind: "checkbox" }>;

type Answer = { deny?: string | undefined; isError?: boolean | undefined };

const BUTTON: Widget = { plugin: "decide", id: "headless", title: "Headless", category: "toolbar", kind: "button", label: "Headless", press: { tool: "mcp__decide__headless", input: { mode: "off" } } };

const BOX: Checkbox = { plugin: "decide", id: "box", title: "Box", category: "toolbar", kind: "checkbox", label: "Run", checked: false, onChanged: { tool: "mcp__decide__toggle", input: { scope: "a" } } };

const NOTE: Widget = { plugin: "decide", id: "note", title: "Note", category: "toolbar", kind: "statustext", parts: [{ text: "x" }] };

function fakeIo(widgets: ReadonlyArray<Widget>, opts: { hidden?: ReadonlyArray<string>; answer?: () => Promise<Answer>; flip?: PressIo["flip"]; restore?: PressIo["restore"] } = {}) {
  const events: Array<string> = [];
  const calls: Array<{ tool: string; input: JsonObject }> = [];
  const logs: Array<string> = [];
  const debugs: Array<string> = [];
  const restores: Array<Checkbox> = [];

  const io: PressIo = {
    widgets: async () => widgets,
    hidden: async () => opts.hidden ?? [],
    flip: opts.flip
      ?? (async (ref) => {
        events.push("flip");

        const w = widgets.find((x) => refOf(x) === ref);

        return w?.kind === "checkbox" ? { ...w, checked: !w.checked } : undefined;
      }),
    restore: opts.restore
      ?? (async (flipped) => {
        events.push("restore");

        restores.push(flipped);

        return flipped;
      }),
    call: async (tool, input) => {
      events.push("call");

      calls.push({ tool, input });

      return opts.answer === undefined ? {} : opts.answer();
    },
    log: (text) => {
      logs.push(text);
    },
    debug: (text) => {
      debugs.push(text);
    },
  };

  return { io, events, calls, logs, debugs, restores };
}

describe("pressWidget on a button", () => {
  it("calls the press tool with its input and writes nothing", async () => {
    const f = fakeIo([BUTTON]);

    await pressWidget(f.io, "decide/headless");

    expect(f.calls).toEqual([{ tool: "mcp__decide__headless", input: { mode: "off" } }]);
    expect(f.logs).toEqual([]);
    expect(f.debugs).toEqual([]);
    expect(f.events).toEqual(["call"]);
  });

  it("calls with an empty input when the button has none", async () => {
    const f = fakeIo([{ ...BUTTON, press: { tool: "mcp__decide__headless" } }]);

    await pressWidget(f.io, "decide/headless");

    expect(f.calls).toEqual([{ tool: "mcp__decide__headless", input: {} }]);
  });

  const failures: Array<[string, () => Promise<Answer>, string]> = [
    ["a deny", async () => ({ deny: "decide is busy" }), "widget-space: Headless failed: decide is busy"],
    ["an error result", async () => ({ isError: true }), "widget-space: Headless failed: the tool reported an error"],
    [
      "a rejection",
      async () => {
        throw new Error("boom");
      },
      "widget-space: Headless failed: boom",
    ],
  ];

  it.each(failures)("%s writes one transcript line and restores nothing", async (_name, answer, line) => {
    const f = fakeIo([BUTTON], { answer });

    await pressWidget(f.io, "decide/headless");

    expect(f.logs).toEqual([line]);
    expect(f.events).toEqual(["call"]);
  });

  it("cuts the reason at 200 characters and keeps 200", async () => {
    const keep = fakeIo([BUTTON], { answer: async () => ({ deny: "r".repeat(200) }) });
    const cut = fakeIo([BUTTON], { answer: async () => ({ deny: "r".repeat(201) }) });

    await pressWidget(keep.io, "decide/headless");

    await pressWidget(cut.io, "decide/headless");

    expect(keep.logs).toEqual([`widget-space: Headless failed: ${"r".repeat(200)}`]);
    expect(cut.logs).toEqual([`widget-space: Headless failed: ${"r".repeat(200)}`]);
  });

  const skipped: Array<[string, ReadonlyArray<Widget>, ReadonlyArray<string>, string]> = [
    ["a missing widget", [], [], "decide/headless"],
    ["a hidden button", [BUTTON], ["decide/headless"], "decide/headless"],
    ["a widget of another kind", [NOTE], [], "decide/note"],
    ["a button whose tool is no mcp tool", [{ ...BUTTON, press: { tool: "Bash" } }], [], "decide/headless"],
  ];

  it.each(skipped)("%s writes one debug line and calls nothing", async (_name, widgets, hidden, ref) => {
    const f = fakeIo(widgets, { hidden });

    await pressWidget(f.io, ref);

    expect(f.debugs).toEqual([`a press on ${ref} found no shown button or checkbox`]);
    expect(f.calls).toEqual([]);
    expect(f.logs).toEqual([]);
    expect(f.events).toEqual([]);
  });
});

describe("pressWidget on a checkbox", () => {
  it("flips from unchecked to checked and calls the owner with the input and checked: true", async () => {
    const f = fakeIo([BOX]);

    await pressWidget(f.io, "decide/box");

    expect(f.calls).toEqual([{ tool: "mcp__decide__toggle", input: { scope: "a", checked: true } }]);
    expect(f.logs).toEqual([]);
    expect(f.debugs).toEqual([]);
  });

  it("flips from checked to unchecked and calls the owner with checked: false", async () => {
    const f = fakeIo([{ ...BOX, checked: true }]);

    await pressWidget(f.io, "decide/box");

    expect(f.calls).toEqual([{ tool: "mcp__decide__toggle", input: { scope: "a", checked: false } }]);
  });

  it("calls with exactly { checked } when onChanged has no input", async () => {
    const f = fakeIo([{ ...BOX, onChanged: { tool: "mcp__decide__toggle" } }]);

    await pressWidget(f.io, "decide/box");

    expect(f.calls).toEqual([{ tool: "mcp__decide__toggle", input: { checked: true } }]);
  });

  it("flips before it calls the owner and never restores after a successful call", async () => {
    const f = fakeIo([BOX]);

    await pressWidget(f.io, "decide/box");

    expect(f.events).toEqual(["flip", "call"]);
    expect(f.restores).toEqual([]);
  });

  it("takes the tool, input, new value and title from the flipped entry, not from the pre-read", async () => {
    const after: Checkbox = { ...BOX, title: "Renamed", checked: true, onChanged: { tool: "mcp__decide__other", input: { scope: "b" } } };
    const f = fakeIo([BOX], { flip: async () => after, answer: async () => ({ deny: "no" }) });

    await pressWidget(f.io, "decide/box");

    expect(f.calls).toEqual([{ tool: "mcp__decide__other", input: { scope: "b", checked: true } }]);
    expect(f.logs).toEqual(["widget-space: Renamed failed: no"]);
  });

  const failures: Array<[string, () => Promise<Answer>, string]> = [
    ["a deny", async () => ({ deny: "decide is busy" }), "widget-space: Box failed: decide is busy"],
    ["an error result", async () => ({ isError: true }), "widget-space: Box failed: the tool reported an error"],
    [
      "a rejection",
      async () => {
        throw new Error("boom");
      },
      "widget-space: Box failed: boom",
    ],
  ];

  it.each(failures)("%s restores the flipped entry and writes one transcript line", async (_name, answer, line) => {
    const f = fakeIo([BOX], { answer });

    await pressWidget(f.io, "decide/box");

    expect(f.events).toEqual(["flip", "call", "restore"]);
    expect(f.restores).toEqual([{ ...BOX, checked: true }]);
    expect(f.logs).toEqual([line]);
    expect(f.debugs).toEqual([]);
  });

  it("cuts the failure reason at 200 characters", async () => {
    const f = fakeIo([BOX], { answer: async () => ({ deny: "r".repeat(201) }) });

    await pressWidget(f.io, "decide/box");

    expect(f.logs).toEqual([`widget-space: Box failed: ${"r".repeat(200)}`]);
  });

  it("logs a failed flip write and does not call the owner", async () => {
    const f = fakeIo([BOX], {
      flip: async () => {
        throw new Error("the widgets changed under the write, try again");
      },
    });

    await pressWidget(f.io, "decide/box");

    expect(f.logs).toEqual(["widget-space: Box failed: the widgets changed under the write, try again"]);
    expect(f.calls).toEqual([]);
    expect(f.restores).toEqual([]);
  });

  it("writes a debug line and does not call the owner when the widget is no checkbox any more", async () => {
    const f = fakeIo([BOX], { flip: async () => undefined });

    await pressWidget(f.io, "decide/box");

    expect(f.debugs).toEqual(["the checkbox decide/box is gone, nothing flipped"]);
    expect(f.calls).toEqual([]);
    expect(f.logs).toEqual([]);
  });

  it("a restore that throws is a debug line and the transcript line is still written", async () => {
    const f = fakeIo([BOX], {
      answer: async () => ({ deny: "no" }),
      restore: async () => {
        throw new Error("disk");
      },
    });

    await pressWidget(f.io, "decide/box");

    expect(f.debugs).toEqual(["restoring decide/box failed: disk"]);
    expect(f.logs).toEqual(["widget-space: Box failed: no"]);
  });

  it("a skipped restore (the entry changed meanwhile) is a debug line and the transcript line is still written", async () => {
    const f = fakeIo([BOX], { answer: async () => ({ deny: "no" }), restore: async () => undefined });

    await pressWidget(f.io, "decide/box");

    expect(f.debugs).toEqual(["the checkbox decide/box changed during the call, the restore is skipped"]);
    expect(f.logs).toEqual(["widget-space: Box failed: no"]);
  });

  const skipped: Array<[string, ReadonlyArray<Widget>, ReadonlyArray<string>]> = [
    ["a hidden checkbox", [BOX], ["decide/box"]],
    ["a checkbox whose tool is no mcp tool", [{ ...BOX, onChanged: { tool: "Bash" } }], []],
    ["a missing checkbox", [], []],
  ];

  it.each(skipped)("%s writes one debug line and flips nothing", async (_name, widgets, hidden) => {
    const f = fakeIo(widgets, { hidden });

    await pressWidget(f.io, "decide/box");

    expect(f.debugs).toEqual(["a press on decide/box found no shown button or checkbox"]);
    expect(f.events).toEqual([]);
  });
});
