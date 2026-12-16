import type { On, RenderElement } from "claude-code";
import { expect, test } from "claude-code/testing";
import type { Engine, MountTarget } from "claude-code/testing";
import { SETTINGS_TITLE, WIDGETS_TITLE } from "./layout/areas.js";
import { readBorder } from "./layout/border.js";
import { enableKey, readEnabled } from "./layout/enabled.js";
import { menuKey, moveKey, rowKey, tabKey } from "./layout/keys.js";
import { readOrder } from "./layout/places.js";
import { readSeparator } from "./layout/separator.js";
import { readSpacers } from "./layout/spacer.js";
import { readHidden } from "./registry/registry.js";
import { MENU_COMMAND, MENU_ID, SET_TOOL_FULL } from "./spec.js";

const START = { cwd: "/proj", surface: "terminal" as const, isInteractive: true };

const PRINT_START = { cwd: "/proj", surface: null, isInteractive: false };

const ROW = { plugin: "widget-space", component: "AbovePrompt", props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns: 80, scroll: { offset: 0, bodyRows: 10 }, view: {} }, surface: "terminal" } as const;

const PANE = { plugin: "widget-space", component: "Pane", requestId: MENU_ID, props: { title: "Widgets", isFocused: true, bodyColumns: 60, placement: "dock", scroll: { offset: 0, bodyRows: 20 }, view: {} }, surface: "terminal" } as const;

const STATUS: MountTarget<"terminal", "StatusLine"> = { plugin: "widget-space", component: "StatusLine", props: { text: "cmd out", isManaged: false, isWorking: false, maxRows: 5, columns: 80 }, surface: "terminal" };

const HINT: MountTarget<"terminal", "PromptHint"> = { plugin: "widget-space", component: "PromptHint", props: { isDraft: false, isWorking: false, hint: "? for shortcuts" }, surface: "terminal" };

const LOAD_SGR = "\u001b[32mload \u001b[0mok";

const RUN_MENU = { command: MENU_COMMAND, args: "", origin: { kind: "composer" as const }, presentation: { isFullscreen: false, columns: 80 } };

const HEADLESS_REF = "decide/headless";

const EFFORT_REF = "jevfort/effort";

const LOAD_REF = "taskflow/load";

const TOOLBAR_SPACER_REF = "widget-space/toolbar-spacer";

const STATUSBAR_SPACER_REF = "widget-space/statusbar-spacer";

const ALL = ["toolbar", "statusbar", "infobar"];

const SEPARATOR_BTN = "s:separator";

const BORDER_BTN = "s:border";

const EFFORT = {
  name: "jevfort",
  tier: "user" as const,
  register(on: On) {
    on("turn.start", async ($, e, next) => {
      await $.tool.call({ tool: "mcp__widget-space__set_widget", id: "effort", title: "Effort band", category: "toolbar", kind: "statustext", parts: [{ text: "low ", color: "blue", bold: true }, { text: "medium ", dim: true }, { text: "high", dim: true }] });

      return next(e);
    });
  },
};

const HEADLESS = {
  name: "decide",
  tier: "user" as const,
  register(on: On) {
    on("turn.start", async ($, e, next) => {
      await $.tool.call({ tool: "mcp__widget-space__set_widget", id: "headless", title: "Headless", category: "toolbar", kind: "button", label: "Headless ✔️", press: { tool: "mcp__decide__headless", input: { mode: "off" } } });

      return next(e);
    });
  },
};

const BOX_REF = "decide/box";

const BOX_OFF = {
  name: "decide",
  tier: "user" as const,
  register(on: On) {
    on("turn.start", async ($, e, next) => {
      await $.tool.call({ tool: "mcp__widget-space__set_widget", id: "box", title: "Box", category: "toolbar", kind: "checkbox", label: "Run", checked: false, onChanged: { tool: "mcp__decide__toggle", input: { scope: "a" } } });

      return next(e);
    });
  },
};

const BOX_ON = {
  name: "decide",
  tier: "user" as const,
  register(on: On) {
    on("turn.start", async ($, e, next) => {
      await $.tool.call({ tool: "mcp__widget-space__set_widget", id: "box", title: "Box", category: "toolbar", kind: "checkbox", label: "Run", checked: true, onChanged: { tool: "mcp__decide__toggle", input: { scope: "a" } } });

      return next(e);
    });
  },
};

const PLACES = {
  name: "taskflow",
  tier: "user" as const,
  register(on: On) {
    on("turn.start", async ($, e, next) => {
      await $.tool.call({ tool: "mcp__widget-space__set_widget", id: "load", title: "Load", category: "statusbar", kind: "statustext", parts: [{ text: "load ", color: "green" }, { text: "ok" }] });

      await $.tool.call({ tool: "mcp__widget-space__set_widget", id: "a", title: "Hint A", category: "infobar", kind: "infotext", text: "a" });

      await $.tool.call({ tool: "mcp__widget-space__set_widget", id: "b", title: "Hint B", category: "infobar", kind: "infotext", text: "b" });

      return next(e);
    });
  },
};

const PEER_REF = "decide/peer";

const PEER = {
  name: "decide",
  tier: "user" as const,
  register(on: On) {
    on("turn.start", async ($, e, next) => {
      await $.tool.call({ tool: "mcp__widget-space__set_widget", id: "peer", title: "Peer", category: "statusbar", kind: "statustext", parts: [{ text: "peer" }] });

      return next(e);
    });
  },
};

async function seed($: Engine) {
  await $.turn.start({ text: "Go.", turnId: "seed" });
}

const CONTEXT_INFO_REF = "widget-space/context-info";

type Fixture = { deny?: boolean; stored?: Array<string>; seeded?: Array<string>; order?: Array<string>; enabled?: Array<string>; spacers?: Array<string>; separator?: boolean; border?: boolean; failOrderSave?: boolean; failSpacersSave?: boolean; failSeparatorSave?: boolean; failBorderSave?: boolean; failFirstRegister?: boolean; failFirstGet?: boolean; limits?: unknown };

function readSaved(key: string, value: unknown) {
  if (key === "hidden") {
    return readHidden(value);
  }

  if (key === "separator") {
    return readSeparator(value);
  }

  if (key === "border") {
    return readBorder(value);
  }

  if (key === "spacers") {
    return readSpacers(value);
  }

  return key === "enabled" ? readEnabled(value) : readOrder(value);
}

function setup(on: On, fx: Fixture = {}) {
  const registered: Array<unknown> = [];
  const specs: Array<string> = [];
  const commands: Array<unknown> = [];
  const descriptions: Array<string> = [];
  const calls: Array<unknown> = [];
  const checks: Array<{ checked: unknown; scope: unknown }> = [];
  const logs: Array<string> = [];
  const opened: Array<{ id: string; title: unknown }> = [];
  const closed: Array<string> = [];
  const stored: Array<{ key: string; value: unknown }> = [];
  const lines: Array<string | null> = [];
  const tails: Array<string | undefined> = [];
  const reads: Array<string> = [];

  on("tool.register", (_$, e) => {
    registered.push(e.name);

    specs.push(JSON.stringify(e));

    return fx.failFirstRegister === true && registered.length === 1 ? { deny: "the session is not bound yet" } : { value: { tool: SET_TOOL_FULL } };
  });

  on("command.register", (_$, e) => {
    commands.push(e.name);

    descriptions.push(String(e.description));

    return { value: { command: String(e.name) } };
  });

  on("tool.call", (_$, e, next) => {
    if (e.tool === "mcp__decide__toggle") {
      checks.push({ checked: e["checked"], scope: e["scope"] });

      return fx.deny === true ? { deny: "decide is busy" } : { result: "toggled" };
    }

    if (e.tool !== "mcp__decide__headless") {
      return next(e);
    }

    calls.push(e["mode"]);

    return fx.deny === true ? { deny: "decide is busy" } : { result: "headless: off" };
  });

  on("ui.log", (_$, e) => {
    logs.push(String(e.text));

    return { value: undefined };
  });

  on("ui.open", (_$, e) => {
    opened.push({ id: String(e.id), title: e.title });

    return { value: { isPlaced: true } };
  });

  on("ui.close", (_$, e) => {
    closed.push(String(e.id));

    return { value: undefined };
  });

  const saved = new Map<string, unknown>([
    ["hidden", fx.stored],
    ["seeded", fx.seeded ?? [CONTEXT_INFO_REF]],
    ["order", fx.order],
    ["enabled", fx.enabled],
    ["spacers", fx.spacers],
    ["separator", fx.separator],
    ["border", fx.border],
    ["limits", fx.limits],
  ]);

  let gets = 0;

  on("store.get", (_$, e) => {
    gets += 1;

    reads.push(String(e.key));

    if (fx.failFirstGet === true && gets === 1) {
      throw new Error("store busy");
    }

    return { value: saved.get(e.key) };
  });

  on("store.set", (_$, e) => {
    if ((fx.failOrderSave === true && e.key === "order") || (fx.failSpacersSave === true && e.key === "spacers") || (fx.failSeparatorSave === true && e.key === "separator") || (fx.failBorderSave === true && e.key === "border")) {
      throw new Error("disk full");
    }

    saved.set(e.key, readSaved(e.key, e.value));

    stored.push({ key: e.key, value: e.value });

    return { value: undefined };
  });

  on("ui.render", { component: "StatusLine" }, (_$, e) => {
    lines.push(e.props.text);

    return { type: "Text", props: {}, children: ["status"] } satisfies RenderElement;
  });

  on("ui.render", { component: "PromptHint" }, (_$, e) => {
    tails.push(e.props.tail);

    return { type: "Text", props: {}, children: ["hint"] } satisfies RenderElement;
  });

  on("session.start", async (_$, e) => ({ cwd: e.cwd }));

  on("turn.start", (_$, e) => ({ turnId: e.turnId }));

  return { registered, specs, commands, descriptions, calls, checks, logs, opened, closed, stored, lines, tails, reads };
}

test("set_widget is kept out of the model's tool list", async ($) => {
  expect(await $.tool.offer({ tool: SET_TOOL_FULL, provider: { plugin: "widget-space", tier: "user" }, for: "list" })).toEqual({ isOffered: false });
});

test("session.start registers the set_widget tool and the /widgets command", async ($, on) => {
  const w = setup(on);

  await $.session.start(START);

  expect(w.registered).toEqual(["set_widget"]);
  expect(w.commands).toEqual(["widgets"]);
  expect(w.descriptions).toEqual(["Show, hide and order the widgets"]);
});

test("session.start registers a set_widget schema that offers the checkbox kind with its checked and onChanged fields", async ($, on) => {
  const w = setup(on);

  await $.session.start(START);

  expect(w.specs).toHaveLength(1);
  expect(JSON.parse(w.specs[0] ?? "null")).toMatchObject({ name: "set_widget", inputSchema: { properties: { kind: { type: "string", enum: ["statustext", "button", "infotext", "checkbox"] }, checked: { type: "boolean" }, onChanged: { type: "object" } } } });
});

test("a failed tool registration is retried at the next turn start, once it succeeded no more", async ($, on) => {
  const w = setup(on, { failFirstRegister: true });

  await $.session.start(START);

  expect(w.registered).toEqual(["set_widget"]);

  await $.turn.start({ text: "Go.", turnId: "t1" });

  expect(w.registered).toEqual(["set_widget", "set_widget"]);

  await $.turn.start({ text: "Go on.", turnId: "t2" });

  expect(w.registered).toEqual(["set_widget", "set_widget"]);
  expect(w.commands).toEqual(["widgets"]);
});

test("a set_widget call the engine raises (no plugin origin) is denied", async ($, on) => {
  setup(on);

  await $.session.start(START);

  expect(await $.tool.call({ tool: SET_TOOL_FULL, id: "x", title: "X", category: "toolbar", kind: "statustext", parts: [] })).toEqual({ deny: "set_widget: only plugins can set widgets" });
});

test("the row shows each part as its own styled text and the button", { plugins: [EFFORT, HEADLESS] }, async ($, on) => {
  setup(on);

  await $.session.start(START);

  await seed($);

  const ui = await $.ui.mount(ROW);

  const low = await ui.find({ type: "Text", text: /^low $/ });

  expect(low?.props["color"]).toBe("blue");
  expect(low?.props["bold"]).toBe(true);

  expect((await ui.find({ type: "Text", text: /^medium $/ }))?.props["dimColor"]).toBe(true);

  expect((await ui.find({ type: "Button", key: rowKey(HEADLESS_REF) }))?.props["label"]).toBe("Headless ✔️");

  await ui.unmount();
});

test("a hidden widget is not drawn, the others are", { plugins: [EFFORT, HEADLESS] }, async ($, on) => {
  setup(on, { stored: [HEADLESS_REF] });

  await $.session.start(START);

  await seed($);

  const ui = await $.ui.mount(ROW);

  expect(await ui.find({ type: "Button", key: rowKey(HEADLESS_REF) })).toBeUndefined();

  expect(await ui.find({ type: "Text", text: /^low $/ })).toBeDefined();

  await ui.unmount();
});

test("while a survey holds the band the row passes", { plugins: [EFFORT, HEADLESS] }, async ($, on) => {
  setup(on);

  await $.session.start(START);

  await seed($);

  const ui = await $.ui.mount({ ...ROW, props: { ...ROW.props, hasSurvey: true } });

  expect(await ui.find({ type: "Button", key: rowKey(HEADLESS_REF) })).toBeUndefined();

  expect(await ui.find({ type: "Text", text: /^low $/ })).toBeUndefined();

  await ui.unmount();
});

test("claude -p draws no row", { plugins: [EFFORT, HEADLESS] }, async ($, on) => {
  setup(on);

  await $.session.start(PRINT_START);

  await seed($);

  const ui = await $.ui.mount(ROW);

  expect(await ui.find({ type: "Button", key: rowKey(HEADLESS_REF) })).toBeUndefined();

  expect(await ui.find({ type: "Text", text: /^low $/ })).toBeUndefined();

  await ui.unmount();
});

test("a press on a button calls the owner's tool with its input", { plugins: [HEADLESS] }, async ($, on) => {
  const w = setup(on);

  await $.session.start(START);

  await seed($);

  const ui = await $.ui.mount(ROW);

  await ui.press({ plugin: "widget-space", key: rowKey(HEADLESS_REF) });

  expect(w.calls).toEqual(["off"]);
  expect(w.logs.filter((l) => l.startsWith("widget-space:"))).toEqual([]);

  await ui.unmount();
});

test("a press whose tool denies writes one transcript line naming the widget", { plugins: [HEADLESS] }, async ($, on) => {
  const w = setup(on, { deny: true });

  await $.session.start(START);

  await seed($);

  const ui = await $.ui.mount(ROW);

  await ui.press({ plugin: "widget-space", key: rowKey(HEADLESS_REF) });

  expect(w.calls).toEqual(["off"]);
  expect(w.logs).toContain("widget-space: Headless failed: decide is busy");

  await ui.unmount();
});

const boxRows: Array<[string, typeof BOX_OFF, string]> = [
  ["unchecked", BOX_OFF, "✖️ Run"],
  ["checked", BOX_ON, "✔️ Run"],
];

for (const [name, plugin, want] of boxRows) {
  test(`an ${name} checkbox is drawn as a button labelled ${want}`, { plugins: [plugin] }, async ($, on) => {
    setup(on);

    await $.session.start(START);

    await seed($);

    const ui = await $.ui.mount(ROW);

    expect((await ui.find({ type: "Button", key: rowKey(BOX_REF) }))?.props["label"]).toBe(want);

    await ui.unmount();
  });
}

test("a press on a checkbox redraws the flipped label and the owner's tool sees checked with its input", { plugins: [BOX_OFF] }, async ($, on) => {
  const w = setup(on);

  await $.session.start(START);

  await seed($);

  const ui = await $.ui.mount(ROW);

  await ui.press({ plugin: "widget-space", key: rowKey(BOX_REF) });

  expect(w.checks).toEqual([{ checked: true, scope: "a" }]);
  expect(w.logs.filter((l) => l.startsWith("widget-space:"))).toEqual([]);

  expect((await ui.find({ type: "Button", key: rowKey(BOX_REF) }))?.props["label"]).toBe("✔️ Run");

  await ui.unmount();
});

test("a press on a checked checkbox calls the owner with checked: false and draws ✖️", { plugins: [BOX_ON] }, async ($, on) => {
  const w = setup(on);

  await $.session.start(START);

  await seed($);

  const ui = await $.ui.mount(ROW);

  await ui.press({ plugin: "widget-space", key: rowKey(BOX_REF) });

  expect(w.checks).toEqual([{ checked: false, scope: "a" }]);

  expect((await ui.find({ type: "Button", key: rowKey(BOX_REF) }))?.props["label"]).toBe("✖️ Run");

  await ui.unmount();
});

test("a checkbox press whose tool denies returns the label to the original and writes the failed line", { plugins: [BOX_OFF] }, async ($, on) => {
  const w = setup(on, { deny: true });

  await $.session.start(START);

  await seed($);

  const ui = await $.ui.mount(ROW);

  await ui.press({ plugin: "widget-space", key: rowKey(BOX_REF) });

  expect(w.checks).toEqual([{ checked: true, scope: "a" }]);
  expect(w.logs).toContain("widget-space: Box failed: decide is busy");

  expect((await ui.find({ type: "Button", key: rowKey(BOX_REF) }))?.props["label"]).toBe("✖️ Run");

  await ui.unmount();
});

// WARNING: the kit presses only drawn Buttons, so a press on a hidden checkbox is tested in set-call.test.ts.
test("a hidden checkbox is not drawn, so it offers no press", { plugins: [EFFORT, BOX_OFF] }, async ($, on) => {
  const w = setup(on, { stored: [BOX_REF] });

  await $.session.start(START);

  await seed($);

  const ui = await $.ui.mount(ROW);

  expect(await ui.find({ type: "Button", key: rowKey(BOX_REF) })).toBeUndefined();

  expect(w.checks).toEqual([]);
  expect(w.logs.filter((l) => l.startsWith("widget-space:"))).toEqual([]);

  await ui.unmount();
});

test("/widgets opens the menu pane and prints nothing", async ($, on) => {
  const w = setup(on);

  await $.session.start(START);

  const r = await $.command.run(RUN_MENU);

  expect(r.text).toBeUndefined();
  expect(w.opened).toEqual([{ id: MENU_ID, title: "Widgets" }]);
});

test("/widgets in claude -p answers with a line and opens nothing", async ($, on) => {
  const w = setup(on);

  await $.session.start(PRINT_START);

  const r = await $.command.run(RUN_MENU);

  expect(r.text).toBe("the widget menu needs an interactive session.");
  expect(w.opened).toEqual([]);
});

test("the menu lists each widget; a toggle hides and shows the widget and persists the choice", { plugins: [EFFORT, HEADLESS] }, async ($, on) => {
  const w = setup(on);

  await $.session.start(START);

  await seed($);

  const row = await $.ui.mount(ROW);

  const pane = await $.ui.mount(PANE);

  expect((await pane.find({ type: "Button", key: menuKey("jevfort/effort") }))?.props["label"]).toBe("✔️ Effort band (jevfort)");

  expect((await pane.find({ type: "Button", key: menuKey(HEADLESS_REF) }))?.props["label"]).toBe("✔️ Headless (decide)");

  await pane.press({ plugin: "widget-space", key: menuKey(HEADLESS_REF) });

  expect(w.stored).toEqual([{ key: "hidden", value: [HEADLESS_REF] }]);

  expect(await row.find({ type: "Button", key: rowKey(HEADLESS_REF) })).toBeUndefined();

  expect((await pane.find({ type: "Button", key: menuKey(HEADLESS_REF) }))?.props["label"]).toBe("✖️ Headless (decide)");

  await pane.press({ plugin: "widget-space", key: menuKey(HEADLESS_REF) });

  expect(w.stored.at(-1)).toEqual({ key: "hidden", value: [] });

  expect((await row.find({ type: "Button", key: rowKey(HEADLESS_REF) }))?.props["label"]).toBe("Headless ✔️");

  await row.unmount();

  await pane.unmount();
});

test("a read of the saved choices that fails at session.start is retried at the next turn.start", { plugins: [EFFORT, HEADLESS] }, async ($, on) => {
  setup(on, { stored: [HEADLESS_REF], failFirstGet: true });

  await $.session.start(START);

  await seed($);

  const row = await $.ui.mount(ROW);

  expect(await row.find({ type: "Button", key: rowKey(HEADLESS_REF) })).toBeUndefined();

  await row.unmount();
});

test("a fresh store hides the context infobar widget once and keeps it seeded", { plugins: [EFFORT, HEADLESS] }, async ($, on) => {
  const w = setup(on, { stored: [HEADLESS_REF], seeded: [] });

  await $.session.start(START);

  expect(w.stored).toEqual([{ key: "hidden", value: [HEADLESS_REF, CONTEXT_INFO_REF] }, { key: "seeded", value: [CONTEXT_INFO_REF] }]);
});

test("a seeded context infobar widget is not hidden again", { plugins: [EFFORT, HEADLESS] }, async ($, on) => {
  const w = setup(on);

  await $.session.start(START);

  expect(w.stored).toEqual([]);
});

test("a choice stored in an earlier session hides the widget from the start", { plugins: [EFFORT, HEADLESS] }, async ($, on) => {
  setup(on, { stored: [HEADLESS_REF] });

  await $.session.start(START);

  await seed($);

  const row = await $.ui.mount(ROW);

  const pane = await $.ui.mount(PANE);

  expect(await row.find({ type: "Button", key: rowKey(HEADLESS_REF) })).toBeUndefined();

  expect((await pane.find({ type: "Button", key: menuKey(HEADLESS_REF) }))?.props["label"]).toBe("✖️ Headless (decide)");

  await pane.unmount();

  await row.unmount();
});

test("with no widget registered the Toolbar tab lists only its spacer, the Infobar tab says so, and no Close button is drawn", async ($, on) => {
  setup(on);

  await $.session.start(START);

  const pane = await $.ui.mount(PANE);

  expect((await pane.find({ type: "Button", key: menuKey(TOOLBAR_SPACER_REF) }))?.props["label"]).toBe("✖️ Spacer (widget-space)");

  expect(await pane.find({ type: "Text", text: /^No widgets registered\.$/ })).toBeUndefined();

  expect(await pane.find({ type: "Button", key: "m:close" })).toBeUndefined();

  await pane.press({ plugin: "widget-space", key: tabKey("infobar") });

  expect(await pane.find({ type: "Text", text: /^No widgets registered\.$/ })).toBeDefined();

  await pane.unmount();
});

test("the menu pane draws three round-bordered areas, the Tabs area without a title", async ($, on) => {
  setup(on);

  await $.session.start(START);

  const pane = await $.ui.mount(PANE);

  const boxes = (await pane.findAll({ type: "Box" })).filter((box) => box.props["borderStyle"] === "round");

  expect(boxes).toHaveLength(3);

  for (const title of [SETTINGS_TITLE, WIDGETS_TITLE]) {
    expect(await pane.find({ type: "Text", text: new RegExp(`^${title}$`) })).toBeDefined();
  }

  expect(await pane.find({ type: "Text", text: /^Tabs$/ })).toBeUndefined();

  await pane.unmount();
});

test("the menu shows three capitalized tabs, the active one primary, and a tab press switches the list to that place", { plugins: [EFFORT, HEADLESS, PLACES] }, async ($, on) => {
  setup(on);

  await $.session.start(START);

  await seed($);

  const pane = await $.ui.mount(PANE);

  expect((await pane.find({ type: "Button", key: tabKey("toolbar") }))?.props["label"]).toBe("Toolbar");

  expect((await pane.find({ type: "Button", key: tabKey("toolbar") }))?.props["variant"]).toBe("primary");

  expect((await pane.find({ type: "Button", key: tabKey("statusbar") }))?.props["label"]).toBe("Statusbar");

  expect((await pane.find({ type: "Button", key: tabKey("statusbar") }))?.props["dimColor"]).toBe(true);

  expect((await pane.find({ type: "Button", key: tabKey("infobar") }))?.props["label"]).toBe("Infobar");

  expect((await pane.find({ type: "Button", key: tabKey("infobar") }))?.props["dimColor"]).toBe(true);

  expect((await pane.find({ type: "Button", key: menuKey(HEADLESS_REF) }))?.props["label"]).toBe("✔️ Headless (decide)");

  expect(await pane.find({ type: "Button", key: menuKey(LOAD_REF) })).toBeUndefined();

  await pane.press({ plugin: "widget-space", key: tabKey("statusbar") });

  expect((await pane.find({ type: "Button", key: tabKey("statusbar") }))?.props["variant"]).toBe("primary");

  expect((await pane.find({ type: "Button", key: menuKey(LOAD_REF) }))?.props["label"]).toBe("✔️ Load (taskflow)");

  expect(await pane.find({ type: "Button", key: menuKey(HEADLESS_REF) })).toBeUndefined();

  await pane.unmount();
});

test("a tab without widgets says so", { plugins: [EFFORT] }, async ($, on) => {
  setup(on);

  await $.session.start(START);

  await seed($);

  const pane = await $.ui.mount(PANE);

  await pane.press({ plugin: "widget-space", key: tabKey("infobar") });

  expect(await pane.find({ type: "Text", text: /^No widgets registered\.$/ })).toBeDefined();

  await pane.unmount();
});

test("an arrow press saves the new order and redraws the row and the menu in it", { plugins: [EFFORT, HEADLESS] }, async ($, on) => {
  const w = setup(on, { order: [EFFORT_REF, HEADLESS_REF] });

  await $.session.start(START);

  await seed($);

  const row = await $.ui.mount(ROW);

  const pane = await $.ui.mount(PANE);

  expect(JSON.stringify(await row.drawn())).toMatch(/low .*Headless ✔️/s);

  expect((await pane.find({ type: "Button", key: moveKey(EFFORT_REF, -1) }))?.props["dimColor"]).toBe(true);

  expect((await pane.find({ type: "Button", key: moveKey(HEADLESS_REF, -1) }))?.props["label"]).toBe("↑");

  expect((await pane.find({ type: "Button", key: moveKey(HEADLESS_REF, -1) }))?.props["dimColor"]).toBeUndefined();

  expect((await pane.find({ type: "Button", key: moveKey(HEADLESS_REF, 1) }))?.props["label"]).toBe("↓");

  await pane.press({ plugin: "widget-space", key: moveKey(HEADLESS_REF, -1) });

  expect(w.stored).toEqual([{ key: "order", value: [HEADLESS_REF, EFFORT_REF, TOOLBAR_SPACER_REF, STATUSBAR_SPACER_REF] }]);

  expect(JSON.stringify(await row.drawn())).toMatch(/Headless ✔️.*low /s);

  expect((await pane.find({ type: "Button", key: moveKey(HEADLESS_REF, -1) }))?.props["dimColor"]).toBe(true);

  await pane.unmount();

  await row.unmount();
});

test("an order saved in an earlier session applies from the start", { plugins: [EFFORT, HEADLESS] }, async ($, on) => {
  setup(on, { order: [HEADLESS_REF, EFFORT_REF] });

  await $.session.start(START);

  await seed($);

  const row = await $.ui.mount(ROW);

  expect(JSON.stringify(await row.drawn())).toMatch(/Headless ✔️.*low /s);

  await row.unmount();
});

test("an arrow at the edge of its place saves nothing", { plugins: [EFFORT, HEADLESS] }, async ($, on) => {
  const w = setup(on, { order: [EFFORT_REF, HEADLESS_REF] });

  await $.session.start(START);

  await seed($);

  const pane = await $.ui.mount(PANE);

  await pane.press({ plugin: "widget-space", key: moveKey(EFFORT_REF, -1) });

  await pane.press({ plugin: "widget-space", key: moveKey(TOOLBAR_SPACER_REF, 1) });

  expect(w.stored).toEqual([]);

  await pane.unmount();
});

test("an arrow press on the spacer row moves the spacer and saves the order", { plugins: [EFFORT, HEADLESS] }, async ($, on) => {
  const w = setup(on, { order: [EFFORT_REF, HEADLESS_REF] });

  await $.session.start(START);

  await seed($);

  const pane = await $.ui.mount(PANE);

  expect((await pane.find({ type: "Button", key: moveKey(TOOLBAR_SPACER_REF, 1) }))?.props["dimColor"]).toBe(true);

  expect((await pane.find({ type: "Button", key: moveKey(HEADLESS_REF, 1) }))?.props["dimColor"]).toBeUndefined();

  await pane.press({ plugin: "widget-space", key: moveKey(TOOLBAR_SPACER_REF, -1) });

  expect(w.stored).toEqual([{ key: "order", value: [EFFORT_REF, TOOLBAR_SPACER_REF, HEADLESS_REF, STATUSBAR_SPACER_REF] }]);

  expect((await pane.find({ type: "Button", key: moveKey(HEADLESS_REF, 1) }))?.props["dimColor"]).toBe(true);

  await pane.unmount();
});

test("a failed save of the order writes one transcript line", { plugins: [EFFORT, HEADLESS] }, async ($, on) => {
  const w = setup(on, { order: [EFFORT_REF, HEADLESS_REF], failOrderSave: true });

  await $.session.start(START);

  await seed($);

  const pane = await $.ui.mount(PANE);

  await pane.press({ plugin: "widget-space", key: moveKey(HEADLESS_REF, -1) });

  expect(w.logs.filter((l) => l.startsWith("widget-space: saving the order failed: "))).toHaveLength(1);

  await pane.unmount();
});

const statusRows: Array<[string, MountTarget<"terminal", "StatusLine">, string | null]> = [
  ["is added under the command's output", STATUS, `cmd out\n${LOAD_SGR}`],
  ["stands alone without command output", { ...STATUS, props: { ...STATUS.props, text: null } }, LOAD_SGR],
  ["is left out where no row is to spare", { ...STATUS, props: { ...STATUS.props, maxRows: 0 } }, "cmd out"],
];

for (const [name, target, want] of statusRows) {
  test(`the statusbar line ${name}`, { plugins: [PLACES] }, async ($, on) => {
    const w = setup(on, { enabled: ALL });

    await $.session.start(START);

    await seed($);

    const ui = await $.ui.mount(target);

    expect(w.lines.at(-1)).toBe(want);

    await ui.unmount();
  });
}

test("the statusbar line joins two widgets with the dim middle dot by default", { plugins: [PLACES, PEER] }, async ($, on) => {
  const w = setup(on, { enabled: ALL, order: [LOAD_REF, PEER_REF] });

  await $.session.start(START);

  await seed($);

  const ui = await $.ui.mount(STATUS);

  expect(w.lines.at(-1)).toBe(`cmd out\n${LOAD_SGR}\u001b[2m · \u001b[0mpeer`);

  await ui.unmount();
});

const hintRows: Array<[string, typeof HINT, string]> = [
  ["after an earlier tail, two spaces apart", { ...HINT, props: { ...HINT.props, tail: "context 5%" } }, "context 5%  a · b"],
  ["as the only tail", HINT, "  a · b"],
];

for (const [name, target, want] of hintRows) {
  test(`the infobar infotexts are added ${name}`, { plugins: [PLACES] }, async ($, on) => {
    const w = setup(on);

    await $.session.start(START);

    await seed($);

    const ui = await $.ui.mount(target);

    expect(w.tails.at(-1)).toBe(want);

    await ui.unmount();
  });
}

test("a hidden infotext is left out of the hint tail", { plugins: [PLACES] }, async ($, on) => {
  const w = setup(on, { stored: ["taskflow/a"] });

  await $.session.start(START);

  await seed($);

  const ui = await $.ui.mount(HINT);

  expect(w.tails.at(-1)).toBe("  b");

  await ui.unmount();
});

test("claude -p adds nothing to the status line and the prompt hint", { plugins: [PLACES] }, async ($, on) => {
  const w = setup(on, { enabled: ALL });

  await $.session.start(PRINT_START);

  await seed($);

  const status = await $.ui.mount(STATUS);

  const hint = await $.ui.mount(HINT);

  expect(w.lines.length).toBeGreaterThan(0);
  expect(w.lines.at(-1)).toBe("cmd out");
  expect(w.tails.length).toBeGreaterThan(0);
  expect(w.tails.at(-1)).toBeUndefined();

  await hint.unmount();

  await status.unmount();
});

test("by default the toolbar row and the infobar tail draw, the statusbar line does not", { plugins: [EFFORT, PLACES] }, async ($, on) => {
  const w = setup(on);

  await $.session.start(START);

  await seed($);

  const row = await $.ui.mount(ROW);

  expect(await row.find({ type: "Text", text: /^low $/ })).toBeDefined();

  const status = await $.ui.mount(STATUS);

  expect(w.lines.length).toBeGreaterThan(0);
  expect(w.lines.at(-1)).toBe("cmd out");

  const hint = await $.ui.mount(HINT);

  expect(w.tails.at(-1)).toBe("  a · b");

  await hint.unmount();

  await status.unmount();

  await row.unmount();
});

test("with every place switched off nothing is drawn", { plugins: [EFFORT, PLACES] }, async ($, on) => {
  const w = setup(on, { enabled: [] });

  await $.session.start(START);

  await seed($);

  const row = await $.ui.mount(ROW);

  expect(await row.find({ type: "Text", text: /^low $/ })).toBeUndefined();

  const status = await $.ui.mount(STATUS);

  expect(w.lines.length).toBeGreaterThan(0);
  expect(w.lines.at(-1)).toBe("cmd out");

  const hint = await $.ui.mount(HINT);

  expect(w.tails.length).toBeGreaterThan(0);
  expect(w.tails.at(-1)).toBeUndefined();

  await hint.unmount();

  await status.unmount();

  await row.unmount();
});

test("an enabled toolbar whose only widget is hidden draws no row", { plugins: [HEADLESS] }, async ($, on) => {
  setup(on, { stored: [HEADLESS_REF] });

  await $.session.start(START);

  await seed($);

  const row = await $.ui.mount(ROW);

  expect(await row.find({ type: "Button", key: rowKey(HEADLESS_REF) })).toBeUndefined();

  await row.unmount();
});

test("an enabled infobar whose widgets are all hidden adds no tail", { plugins: [PLACES] }, async ($, on) => {
  const w = setup(on, { stored: ["taskflow/a", "taskflow/b"] });

  await $.session.start(START);

  await seed($);

  const hint = await $.ui.mount(HINT);

  expect(w.tails.length).toBeGreaterThan(0);
  expect(w.tails.at(-1)).toBeUndefined();

  await hint.unmount();
});

test("the active tab shows its Show checkbox with the capitalized place", async ($, on) => {
  setup(on);

  await $.session.start(START);

  const pane = await $.ui.mount(PANE);

  expect((await pane.find({ type: "Button", key: enableKey("toolbar") }))?.props["label"]).toBe("✔️ Show Toolbar");

  expect(await pane.find({ type: "Button", key: enableKey("statusbar") })).toBeUndefined();

  await pane.press({ plugin: "widget-space", key: tabKey("statusbar") });

  expect((await pane.find({ type: "Button", key: enableKey("statusbar") }))?.props["label"]).toBe("✖️ Show Statusbar");

  expect(await pane.find({ type: "Button", key: enableKey("toolbar") })).toBeUndefined();

  await pane.press({ plugin: "widget-space", key: tabKey("infobar") });

  expect((await pane.find({ type: "Button", key: enableKey("infobar") }))?.props["label"]).toBe("✔️ Show Infobar");

  await pane.unmount();
});

test("the Statusbar tab's Settings area shows the Separator checkbox, the Toolbar and Infobar tabs do not", async ($, on) => {
  setup(on);

  await $.session.start(START);

  const pane = await $.ui.mount(PANE);

  expect(await pane.find({ type: "Button", key: SEPARATOR_BTN })).toBeUndefined();

  await pane.press({ plugin: "widget-space", key: tabKey("statusbar") });

  expect((await pane.find({ type: "Button", key: SEPARATOR_BTN }))?.props["label"]).toBe("✔️ Separator");

  await pane.press({ plugin: "widget-space", key: tabKey("infobar") });

  expect(await pane.find({ type: "Button", key: SEPARATOR_BTN })).toBeUndefined();

  await pane.unmount();
});

test("the Show checkbox switches a place on and off and saves the choice", { plugins: [PLACES] }, async ($, on) => {
  const w = setup(on);

  await $.session.start(START);

  await seed($);

  const pane = await $.ui.mount(PANE);

  await pane.press({ plugin: "widget-space", key: tabKey("statusbar") });

  await pane.press({ plugin: "widget-space", key: enableKey("statusbar") });

  expect(w.stored).toEqual([{ key: "enabled", value: ["toolbar", "statusbar", "infobar"] }]);

  expect((await pane.find({ type: "Button", key: enableKey("statusbar") }))?.props["label"]).toBe("✔️ Show Statusbar");

  const beforeOn = w.lines.length;

  const statusOn = await $.ui.mount(STATUS);

  expect(w.lines.length).toBeGreaterThan(beforeOn);
  expect(w.lines.at(-1)).toBe(`cmd out\n${LOAD_SGR}`);

  await statusOn.unmount();

  await pane.press({ plugin: "widget-space", key: enableKey("statusbar") });

  expect(w.stored.at(-1)).toEqual({ key: "enabled", value: ["toolbar", "infobar"] });

  expect((await pane.find({ type: "Button", key: enableKey("statusbar") }))?.props["label"]).toBe("✖️ Show Statusbar");

  const beforeOff = w.lines.length;

  const statusOff = await $.ui.mount(STATUS);

  expect(w.lines.length).toBeGreaterThan(beforeOff);
  expect(w.lines.at(-1)).toBe("cmd out");

  await statusOff.unmount();

  await pane.unmount();
});

test("enabled places saved in an earlier session apply from the start", { plugins: [EFFORT, PLACES] }, async ($, on) => {
  const w = setup(on, { enabled: ["statusbar"] });

  await $.session.start(START);

  await seed($);

  const row = await $.ui.mount(ROW);

  expect(await row.find({ type: "Text", text: /^low $/ })).toBeUndefined();

  const status = await $.ui.mount(STATUS);

  expect(w.lines.at(-1)).toBe(`cmd out\n${LOAD_SGR}`);

  const hint = await $.ui.mount(HINT);

  expect(w.tails.length).toBeGreaterThan(0);
  expect(w.tails.at(-1)).toBeUndefined();

  await hint.unmount();

  await status.unmount();

  await row.unmount();
});

test("a Show press switches no tab, toggles no widget and keeps the menu open", { plugins: [EFFORT, HEADLESS] }, async ($, on) => {
  const w = setup(on);

  await $.session.start(START);

  await seed($);

  const pane = await $.ui.mount(PANE);

  await pane.press({ plugin: "widget-space", key: enableKey("toolbar") });

  expect(w.stored).toEqual([{ key: "enabled", value: ["infobar"] }]);
  expect(w.closed).toEqual([]);

  expect((await pane.find({ type: "Button", key: tabKey("toolbar") }))?.props["variant"]).toBe("primary");

  expect((await pane.find({ type: "Button", key: enableKey("toolbar") }))?.props["label"]).toBe("✖️ Show Toolbar");

  expect((await pane.find({ type: "Button", key: menuKey(HEADLESS_REF) }))?.props["label"]).toBe("✔️ Headless (decide)");

  await pane.unmount();
});

test("by default the row draws no spacer filler", { plugins: [EFFORT, HEADLESS] }, async ($, on) => {
  setup(on);

  await $.session.start(START);

  await seed($);

  const row = await $.ui.mount(ROW);

  expect(await row.find({ type: "Text", text: /^low $/ })).toBeDefined();

  expect((await row.findAll({ type: "Box" })).filter((b) => b.props["flexGrow"] === 1)).toEqual([]);

  await row.unmount();
});

test("a toolbar spacer saved on in an earlier session draws a filler at its slot", { plugins: [EFFORT, HEADLESS] }, async ($, on) => {
  setup(on, { spacers: ["toolbar"], order: [EFFORT_REF, TOOLBAR_SPACER_REF, HEADLESS_REF] });

  await $.session.start(START);

  await seed($);

  const row = await $.ui.mount(ROW);

  expect((await row.findAll({ type: "Box" })).filter((b) => b.props["flexGrow"] === 1)).toHaveLength(1);

  expect(await row.findAll({ type: "Text", text: /^ $/ })).toHaveLength(2);

  expect(JSON.stringify(await row.drawn())).toMatch(/high.*flexGrow.*Headless ✔️/s);

  const pane = await $.ui.mount(PANE);

  expect((await pane.find({ type: "Button", key: menuKey(TOOLBAR_SPACER_REF) }))?.props["label"]).toBe("✔️ Spacer (widget-space)");

  await pane.unmount();

  await row.unmount();
});

test("a press on the spacer row switches it on and off, saves spacers and leaves hidden alone", { plugins: [EFFORT, HEADLESS] }, async ($, on) => {
  const w = setup(on, { order: [EFFORT_REF, TOOLBAR_SPACER_REF, HEADLESS_REF] });

  await $.session.start(START);

  await seed($);

  const row = await $.ui.mount(ROW);

  const pane = await $.ui.mount(PANE);

  expect((await pane.find({ type: "Button", key: menuKey(TOOLBAR_SPACER_REF) }))?.props["label"]).toBe("✖️ Spacer (widget-space)");

  await pane.press({ plugin: "widget-space", key: menuKey(TOOLBAR_SPACER_REF) });

  expect(w.stored).toEqual([{ key: "spacers", value: ["toolbar"] }]);

  expect((await pane.find({ type: "Button", key: menuKey(TOOLBAR_SPACER_REF) }))?.props["label"]).toBe("✔️ Spacer (widget-space)");

  expect((await row.findAll({ type: "Box" })).filter((b) => b.props["flexGrow"] === 1)).toHaveLength(1);

  await pane.press({ plugin: "widget-space", key: menuKey(TOOLBAR_SPACER_REF) });

  expect(w.stored).toEqual([
    { key: "spacers", value: ["toolbar"] },
    { key: "spacers", value: [] },
  ]);

  expect((await row.findAll({ type: "Box" })).filter((b) => b.props["flexGrow"] === 1)).toEqual([]);

  await pane.unmount();

  await row.unmount();
});

test("a failed save of a spacer choice writes one transcript line and changes nothing", { plugins: [EFFORT] }, async ($, on) => {
  const w = setup(on, { failSpacersSave: true });

  await $.session.start(START);

  await seed($);

  const pane = await $.ui.mount(PANE);

  await pane.press({ plugin: "widget-space", key: menuKey(TOOLBAR_SPACER_REF) });

  expect(w.logs.filter((l) => l.startsWith("widget-space: saving the choice failed: "))).toHaveLength(1);

  expect((await pane.find({ type: "Button", key: menuKey(TOOLBAR_SPACER_REF) }))?.props["label"]).toBe("✖️ Spacer (widget-space)");

  await pane.unmount();
});

test("the Statusbar tab lists its own spacer row and the Infobar tab none", { plugins: [PLACES] }, async ($, on) => {
  setup(on, { spacers: ["statusbar"] });

  await $.session.start(START);

  await seed($);

  const pane = await $.ui.mount(PANE);

  await pane.press({ plugin: "widget-space", key: tabKey("statusbar") });

  expect((await pane.find({ type: "Button", key: menuKey(STATUSBAR_SPACER_REF) }))?.props["label"]).toBe("✔️ Spacer (widget-space)");

  expect(await pane.find({ type: "Button", key: menuKey(TOOLBAR_SPACER_REF) })).toBeUndefined();

  await pane.press({ plugin: "widget-space", key: tabKey("infobar") });

  expect(await pane.find({ type: "Button", key: menuKey(STATUSBAR_SPACER_REF) })).toBeUndefined();

  expect(await pane.find({ type: "Button", key: menuKey(TOOLBAR_SPACER_REF) })).toBeUndefined();

  await pane.unmount();
});

test("a statusbar spacer with a widget after it draws the widgets as a row with a filler under the status line node", { plugins: [PLACES] }, async ($, on) => {
  const w = setup(on, { enabled: ["statusbar"], spacers: ["statusbar"], order: [STATUSBAR_SPACER_REF, LOAD_REF] });

  await $.session.start(START);

  await seed($);

  const ui = await $.ui.mount(STATUS);

  expect(w.lines.at(-1)).toBe("cmd out");

  expect(await ui.drawn()).toMatchObject({ type: "Box" });

  const boxes = await ui.findAll({ type: "Box" });

  expect(boxes.filter((b) => b.props["flexDirection"] === "column")).toHaveLength(1);
  expect(boxes.filter((b) => b.props["flexGrow"] === 1)).toHaveLength(1);

  expect(await ui.find({ type: "Text", text: /^status$/ })).toBeDefined();

  expect((await ui.find({ type: "Text", text: /^load $/ }))?.props["color"]).toBe("green");

  expect(await ui.find({ type: "Text", text: /^ok$/ })).toBeDefined();

  expect(JSON.stringify(await ui.drawn())).toMatch(/status.*flexGrow.*load .*ok/s);

  await ui.unmount();
});

const sgrKept: Array<[string, Fixture, MountTarget<"terminal", "StatusLine">, string]> = [
  ["the spacer is last (no widget after it)", { enabled: ["statusbar"], spacers: ["statusbar"] }, STATUS, `cmd out\n${LOAD_SGR}`],
  ["the widget after the spacer is hidden", { enabled: ["statusbar"], spacers: ["statusbar"], order: [STATUSBAR_SPACER_REF, LOAD_REF], stored: [LOAD_REF] }, STATUS, "cmd out"],
  ["the statusbar spacer is off", { enabled: ["statusbar"], order: [STATUSBAR_SPACER_REF, LOAD_REF] }, STATUS, `cmd out\n${LOAD_SGR}`],
  ["only the toolbar spacer is on", { enabled: ["statusbar"], spacers: ["toolbar"], order: [STATUSBAR_SPACER_REF, LOAD_REF] }, STATUS, `cmd out\n${LOAD_SGR}`],
  ["the statusbar place is off", { spacers: ["statusbar"], order: [STATUSBAR_SPACER_REF, LOAD_REF] }, STATUS, "cmd out"],
  ["no row is to spare", { enabled: ["statusbar"], spacers: ["statusbar"], order: [STATUSBAR_SPACER_REF, LOAD_REF] }, { ...STATUS, props: { ...STATUS.props, maxRows: 0 } }, "cmd out"],
];

for (const [name, fx, target, want] of sgrKept) {
  test(`the status line keeps the text path when ${name}`, { plugins: [PLACES] }, async ($, on) => {
    const w = setup(on, fx);

    await $.session.start(START);

    await seed($);

    const ui = await $.ui.mount(target);

    expect(w.lines.at(-1)).toBe(want);

    expect((await ui.findAll({ type: "Box" })).filter((b) => b.props["flexGrow"] === 1)).toEqual([]);

    await ui.unmount();
  });
}

function wipeOnSessionEnd(on: On) {
  const held = new Map<string, { value: unknown; version: number }>();

  on("state.get", (_$, e) => ({ value: held.get(`${e.plugin}/${e.key}`) ?? { value: undefined, version: 0 } }));

  on("state.set", (_$, e) => {
    const key = `${e.plugin}/${e.key}`;

    const version = held.get(key)?.version ?? 0;

    if (e.ifVersion !== undefined && e.ifVersion !== version) {
      return { value: { isSet: false, version } };
    }

    held.set(key, { value: e.value, version: version + 1 });

    return { value: { isSet: true, version: version + 1 } };
  });

  on("session.end", (_$, e) => {
    held.clear();

    return { sessionId: e.sessionId };
  });
}

const CLEAR = { reason: "clear" as const, sessionId: "s1", resume: { id: "s1" } };

test("after /clear the widgets and the saved choices are back at the next turn", { plugins: [EFFORT, HEADLESS] }, async ($, on) => {
  const w = setup(on, { stored: [HEADLESS_REF] });

  wipeOnSessionEnd(on);

  await $.session.start(START);

  await seed($);

  await $.session.end(CLEAR);

  const before = w.stored.length;

  await $.turn.start({ text: "Go.", turnId: "after-clear" });

  const row = await $.ui.mount(ROW);

  expect(await row.find({ type: "Text", text: /^low $/ })).toBeDefined();

  expect(await row.find({ type: "Button", key: rowKey(HEADLESS_REF) })).toBeUndefined();

  const pane = await $.ui.mount(PANE);

  expect(await pane.find({ type: "Button", key: menuKey(EFFORT_REF) })).toBeDefined();

  expect(w.stored.length).toBe(before);

  await pane.unmount();

  await row.unmount();
});

test("two /clear in a row keep the widgets", { plugins: [EFFORT, HEADLESS] }, async ($, on) => {
  setup(on);

  wipeOnSessionEnd(on);

  await $.session.start(START);

  await seed($);

  await $.session.end(CLEAR);

  await $.session.end(CLEAR);

  await $.turn.start({ text: "Go.", turnId: "after-clear" });

  const pane = await $.ui.mount(PANE);

  expect(await pane.find({ type: "Button", key: menuKey(HEADLESS_REF) })).toBeDefined();

  await pane.unmount();
});

test("the toolbar row sits in a round dim frame", { plugins: [EFFORT, HEADLESS] }, async ($, on) => {
  setup(on);

  await $.session.start(START);

  await seed($);

  const row = await $.ui.mount(ROW);

  const frame = await row.find({ type: "Box" });

  expect(frame?.props["borderStyle"]).toBe("round");

  expect(frame?.props["borderDimColor"]).toBe(true);

  expect(frame?.props["paddingX"]).toBe(1);

  expect(frame?.props["flexDirection"]).toBe("row");

  await row.unmount();
});

test("a press on the Separator checkbox switches the statusbar separator off and on, saves it and redraws the status line and the pane", { plugins: [PLACES, PEER] }, async ($, on) => {
  const w = setup(on, { enabled: ALL, order: [LOAD_REF, PEER_REF] });

  await $.session.start(START);

  await seed($);

  const pane = await $.ui.mount(PANE);

  await pane.press({ plugin: "widget-space", key: tabKey("statusbar") });

  expect((await pane.find({ type: "Button", key: SEPARATOR_BTN }))?.props["label"]).toBe("✔️ Separator");

  await pane.press({ plugin: "widget-space", key: SEPARATOR_BTN });

  expect(w.stored).toEqual([{ key: "separator", value: false }]);

  expect((await pane.find({ type: "Button", key: SEPARATOR_BTN }))?.props["label"]).toBe("✖️ Separator");

  const off = await $.ui.mount(STATUS);

  expect(w.lines.at(-1)).toBe(`cmd out\n${LOAD_SGR} peer`);

  await off.unmount();

  await pane.press({ plugin: "widget-space", key: SEPARATOR_BTN });

  expect(w.stored.at(-1)).toEqual({ key: "separator", value: true });

  expect((await pane.find({ type: "Button", key: SEPARATOR_BTN }))?.props["label"]).toBe("✔️ Separator");

  const shown = await $.ui.mount(STATUS);

  expect(w.lines.at(-1)).toBe(`cmd out\n${LOAD_SGR}\u001b[2m · \u001b[0mpeer`);

  await shown.unmount();

  await pane.unmount();
});

test("a separator saved off in an earlier session applies from the start", { plugins: [PLACES, PEER] }, async ($, on) => {
  const w = setup(on, { enabled: ["statusbar"], separator: false, order: [LOAD_REF, PEER_REF] });

  await $.session.start(START);

  await seed($);

  const ui = await $.ui.mount(STATUS);

  expect(w.lines.at(-1)).toBe(`cmd out\n${LOAD_SGR} peer`);

  await ui.unmount();
});

test("a failed save of the separator writes one transcript line and changes nothing", { plugins: [PLACES, PEER] }, async ($, on) => {
  const w = setup(on, { enabled: ALL, order: [LOAD_REF, PEER_REF], failSeparatorSave: true });

  await $.session.start(START);

  await seed($);

  const pane = await $.ui.mount(PANE);

  await pane.press({ plugin: "widget-space", key: tabKey("statusbar") });

  await pane.press({ plugin: "widget-space", key: SEPARATOR_BTN });

  expect(w.logs.filter((l) => l.startsWith("widget-space: saving the choice failed: "))).toHaveLength(1);

  expect((await pane.find({ type: "Button", key: SEPARATOR_BTN }))?.props["label"]).toBe("✔️ Separator");

  await pane.unmount();
});

test("a /clear makes the next turn read the saved separator again", { plugins: [PLACES, PEER] }, async ($, on) => {
  const w = setup(on, { enabled: ["statusbar"], separator: false, order: [LOAD_REF, PEER_REF] });

  on("session.end", (_$, e) => ({ sessionId: String(e.sessionId) }));

  await $.session.start(START);

  const separatorReads = () => w.reads.filter((key) => key === "separator").length;

  expect(separatorReads()).toBe(1);

  await $.session.end({ reason: "clear", sessionId: "s1", resume: { id: "s1" } });

  await $.turn.start({ text: "Go.", turnId: "after-clear" });

  expect(separatorReads()).toBe(2);
});

test("the statusbar shows the 5-hour reading another session shared through the store", { plugins: [] }, async ($, on) => {
  const w = setup(on, { enabled: ["statusbar"], limits: { at: 5000, rateLimits: [{ kind: "five_hour", percentUsed: 42 }] } });

  on("clock.now", () => ({ value: 6000 }));

  on("session.cwd", () => ({ value: "/proj" }));

  on("session.usage", () => ({ value: { startedAt: 0, context: { window: 100, percent: 10 }, rateLimits: [] } }));

  on("fs.exists", (_$, e) => ({ value: String(e.path) === "/proj/.git/HEAD" }));

  on("fs.read", () => ({ value: "ref: refs/heads/main\n" }));

  await $.session.start(START);

  await seed($);

  const ui = await $.ui.mount(STATUS);

  expect(w.reads).toContain("limits");
  expect(w.lines.at(-1)).toContain("42%");

  await ui.unmount();
});

test("the Toolbar tab's Settings area shows the Border checkbox, the Statusbar and Infobar tabs do not", async ($, on) => {
  setup(on);

  await $.session.start(START);

  const pane = await $.ui.mount(PANE);

  expect((await pane.find({ type: "Button", key: BORDER_BTN }))?.props["label"]).toBe("✔️ Border");

  await pane.press({ plugin: "widget-space", key: tabKey("statusbar") });

  expect(await pane.find({ type: "Button", key: BORDER_BTN })).toBeUndefined();

  await pane.press({ plugin: "widget-space", key: tabKey("infobar") });

  expect(await pane.find({ type: "Button", key: BORDER_BTN })).toBeUndefined();

  await pane.unmount();
});

test("a press on the Border checkbox switches the toolbar border off and on, saves it and redraws the row and the pane", { plugins: [EFFORT, HEADLESS] }, async ($, on) => {
  const w = setup(on);

  await $.session.start(START);

  await seed($);

  const row = await $.ui.mount(ROW);

  const pane = await $.ui.mount(PANE);

  expect((await pane.find({ type: "Button", key: BORDER_BTN }))?.props["label"]).toBe("✔️ Border");

  expect((await row.find({ type: "Box" }))?.props["borderStyle"]).toBe("round");

  await pane.press({ plugin: "widget-space", key: BORDER_BTN });

  expect(w.stored).toEqual([{ key: "border", value: false }]);

  expect((await pane.find({ type: "Button", key: BORDER_BTN }))?.props["label"]).toBe("✖️ Border");

  const unframed = await row.find({ type: "Box" });

  expect(unframed?.props["borderStyle"]).toBeUndefined();

  expect(unframed?.props["borderDimColor"]).toBeUndefined();

  expect(unframed?.props["paddingX"]).toBeUndefined();

  expect(unframed?.props["flexDirection"]).toBe("row");

  await pane.press({ plugin: "widget-space", key: BORDER_BTN });

  expect(w.stored.at(-1)).toEqual({ key: "border", value: true });

  expect((await pane.find({ type: "Button", key: BORDER_BTN }))?.props["label"]).toBe("✔️ Border");

  const framed = await row.find({ type: "Box" });

  expect(framed?.props["borderStyle"]).toBe("round");

  expect(framed?.props["borderDimColor"]).toBe(true);

  expect(framed?.props["paddingX"]).toBe(1);

  await pane.unmount();

  await row.unmount();
});

test("a border saved off in an earlier session applies from the start", { plugins: [EFFORT, HEADLESS] }, async ($, on) => {
  setup(on, { border: false });

  await $.session.start(START);

  await seed($);

  const row = await $.ui.mount(ROW);

  const frame = await row.find({ type: "Box" });

  expect(frame?.props["borderStyle"]).toBeUndefined();

  expect(frame?.props["flexDirection"]).toBe("row");

  await row.unmount();
});

test("a failed save of the border writes one transcript line and changes nothing", async ($, on) => {
  const w = setup(on, { failBorderSave: true });

  await $.session.start(START);

  await seed($);

  const pane = await $.ui.mount(PANE);

  await pane.press({ plugin: "widget-space", key: BORDER_BTN });

  expect(w.logs.filter((l) => l.startsWith("widget-space: saving the choice failed: "))).toHaveLength(1);

  expect((await pane.find({ type: "Button", key: BORDER_BTN }))?.props["label"]).toBe("✔️ Border");

  await pane.unmount();
});

test("a /clear makes the next turn read the saved border again", async ($, on) => {
  const w = setup(on, { border: false });

  on("session.end", (_$, e) => ({ sessionId: String(e.sessionId) }));

  await $.session.start(START);

  const borderReads = () => w.reads.filter((key) => key === "border").length;

  expect(borderReads()).toBe(1);

  await $.session.end({ reason: "clear", sessionId: "s1", resume: { id: "s1" } });

  await $.turn.start({ text: "Go.", turnId: "after-clear" });

  expect(borderReads()).toBe(2);
});
