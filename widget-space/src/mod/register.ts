import { read } from "claude-code";
import type { EngineInterface, McpToolName, On, RenderElement } from "claude-code";
import { readBorder } from "./layout/border.js";
import { flipEnabled, readEnabled } from "./layout/enabled.js";
import { readKey, rowKey } from "./layout/keys.js";
import { moveRef, readOrder } from "./layout/places.js";
import type { CATEGORIES } from "./layout/places.js";
import { readSeparator } from "./layout/separator.js";
import { flipSpacer, readSpacers, spacerPlace, withSpacers } from "./layout/spacer.js";
import { MENU_BATCH_TEXT, MENU_DESCRIPTION, MENU_TITLE, TAIL_GAP } from "./layout/texts.js";
import { ensureRegistered } from "./registry/ensure-registered.js";
import type { Reg, RegCalls } from "./registry/ensure-registered.js";
import { pressWidget } from "./registry/press.js";
import { readHidden, toggleHidden } from "./registry/registry.js";
import { parseSetInput } from "./registry/validate.js";
import { flipChecked, reseedWidgets, restoreChecked, saveWidget } from "./registry/widget-write.js";
import type { Memory } from "./registry/widget-write.js";
import { enabledView, hintView, menuView, rowView, statusView } from "./render/atoms.js";
import { rowTree, statusTree } from "./render/draw.js";
import { paneTree } from "./render/pane.js";
import type { statusSplit } from "./render/view.js";
import { MENU_COMMAND, MENU_ID, SET_SPEC, SET_TOOL, SET_TOOL_FULL } from "./spec.js";
import { readReading } from "./status/limits.js";
import { newStatusState, statusRunner } from "./status/run.js";
import type { StatusState } from "./status/run.js";
import { messageOf } from "./text.js";

function log($: EngineInterface, text: string, to: "transcript" | "debug" = "transcript") {
  try {
    $.ui.log(text, { to });
  } catch (error) {
    if (to === "transcript") {
      log($, `a log line failed (${messageOf(error)}): ${text}`, "debug");
    }
  }
}

const debug = ($: EngineInterface, text: string) => log($, text, "debug");

type Run = { batch: boolean; isCleared: boolean };

type Category = (typeof CATEGORIES)[number];

type StoreKey = "hidden" | "order" | "enabled" | "spacers" | "separator" | "border";

async function restoreKey($: EngineInterface, key: StoreKey, apply: (stored: unknown) => Promise<void>) {
  let stored: unknown;

  try {
    stored = await $.store.get(key);
  } catch (error) {
    debug($, `reading the saved ${key} failed, it stays unknown: ${messageOf(error)}`);

    return false;
  }

  try {
    await apply(stored);
  } catch (error) {
    debug($, `restoring the saved ${key} failed: ${messageOf(error)}`);

    return false;
  }

  return true;
}

type Restored = Record<StoreKey, boolean>;

async function ensureRestored($: EngineInterface, restored: Restored) {
  const entries: Array<[StoreKey, (v: unknown) => Promise<void>]> = [
    ["hidden", async (v) => { await $.state.set({ plugin: "widget-space", key: "hidden" }, readHidden(v)); }],
    ["order", async (v) => { await $.state.set({ plugin: "widget-space", key: "order" }, readOrder(v)); }],
    ["enabled", async (v) => { await $.state.set({ plugin: "widget-space", key: "enabled" }, readEnabled(v)); }],
    ["spacers", async (v) => { await $.state.set({ plugin: "widget-space", key: "spacers" }, readSpacers(v)); }],
    ["separator", async (v) => { await $.state.set({ plugin: "widget-space", key: "separator" }, readSeparator(v)); }],
    ["border", async (v) => { await $.state.set({ plugin: "widget-space", key: "border" }, readBorder(v)); }],
  ];

  for (const [key, apply] of entries) {
    if (!restored[key]) {
      restored[key] = await restoreKey($, key, apply);
    }
  }
}

function runnerOf($: EngineInterface, memory: Memory, status: StatusState) {
  return statusRunner(status, {
    cwd: () => $.session.cwd(),
    usage: () => $.session.usage(),
    now: () => $.clock.now(),
    readLimits: async () => readReading(await $.store.get("limits")),
    saveLimits: (reading) => $.store.set("limits", reading),
    exists: (path) => $.fs.exists(path),
    read: (path) => $.fs.read(path),
    readStore: async (key) => readHidden(await $.store.get(key)),
    saveHidden: async (hidden) => {
      await $.store.set("hidden", hidden);

      await $.state.set({ plugin: "widget-space", key: "hidden" }, hidden);
    },
    saveSeeded: (seeded) => $.store.set("seeded", seeded),
    save: (widget) => saveWidget($, memory, widget),
    every: (ms, fn) => $.clock.every(ms, fn),
    debug: (text) => debug($, text),
  });
}

async function readWidgets($: EngineInterface) {
  return (await $.state.get({ plugin: "widget-space", key: "widgets" })).value ?? [];
}

async function readHiddenRefs($: EngineInterface) {
  return (await $.state.get({ plugin: "widget-space", key: "hidden" })).value ?? [];
}

async function readEnabledPlaces($: EngineInterface) {
  return read($, enabledView);
}

const isMcpName = (tool: string): tool is McpToolName => tool.startsWith("mcp__");

async function pressRow($: EngineInterface, ref: string, memory: Memory) {
  await pressWidget(
    {
      widgets: () => readWidgets($),
      hidden: () => readHiddenRefs($),
      flip: (r) => flipChecked($, memory, r),
      restore: (c) => restoreChecked($, memory, c),
      call: (tool, input) => (isMcpName(tool) ? $.tool.call({ ...input, tool }) : Promise.reject(new Error("not a tool name"))),
      log: (t) => log($, t),
      debug: (t) => debug($, t),
    },
    ref,
  );
}

async function toggle($: EngineInterface, ref: string) {
  try {
    const next = toggleHidden(readHidden(await $.store.get("hidden")), ref);

    await $.store.set("hidden", next);

    await $.state.set({ plugin: "widget-space", key: "hidden" }, next);
  } catch (error) {
    log($, `widget-space: saving the choice failed: ${messageOf(error)}`);
  }
}

async function move($: EngineInterface, ref: string, by: -1 | 1) {
  try {
    const next = moveRef(withSpacers(await readWidgets($)), readOrder(await $.store.get("order")), ref, by);

    if (next === undefined) {
      return;
    }

    await $.store.set("order", next);

    await $.state.set({ plugin: "widget-space", key: "order" }, next);
  } catch (error) {
    log($, `widget-space: saving the order failed: ${messageOf(error)}`);
  }
}

async function switchSpacer($: EngineInterface, place: Parameters<typeof flipSpacer>[1]) {
  try {
    const next = flipSpacer(readSpacers(await $.store.get("spacers")), place);

    await $.store.set("spacers", next);

    await $.state.set({ plugin: "widget-space", key: "spacers" }, next);
  } catch (error) {
    log($, `widget-space: saving the choice failed: ${messageOf(error)}`);
  }
}

async function switchTab($: EngineInterface, category: Category) {
  try {
    await $.state.set({ plugin: "widget-space", key: "tab" }, category);
  } catch (error) {
    debug($, `switching the tab failed: ${messageOf(error)}`);
  }
}

async function switchEnabled($: EngineInterface, category: Category) {
  try {
    const next = flipEnabled(readEnabled(await $.store.get("enabled")), category);

    await $.store.set("enabled", next);

    await $.state.set({ plugin: "widget-space", key: "enabled" }, next);
  } catch (error) {
    log($, `widget-space: saving the choice failed: ${messageOf(error)}`);
  }
}

async function switchFlag($: EngineInterface, key: "separator" | "border", readFlag: (value: unknown) => boolean) {
  try {
    const next = !readFlag(await $.store.get(key));

    await $.store.set(key, next);

    if (key === "border") {
      await $.state.set({ plugin: "widget-space", key: "border" }, next);
    } else {
      await $.state.set({ plugin: "widget-space", key: "separator" }, next);
    }
  } catch (error) {
    log($, `widget-space: saving the choice failed: ${messageOf(error)}`);
  }
}

async function afterClear($: EngineInterface, memory: Memory, status: StatusState, run: Run) {
  try {
    await reseedWidgets($, memory);

    await runnerOf($, memory, status).start();

    run.isCleared = false;
  } catch (error) {
    debug($, `restoring the widgets after /clear failed, retrying at the next turn: ${messageOf(error)}`);
  }
}

const regCallsOf = ($: EngineInterface) =>
  ({
    registerTool: async () => {
      await $.tool.register(SET_SPEC);
    },
    registerCommand: async () => {
      await $.command.register({ name: MENU_COMMAND, description: MENU_DESCRIPTION, immediate: true });
    },
    debug: (text: string) => debug($, text),
  }) satisfies RegCalls;

/**
 * Registers widget-space's hooks: the hidden `set_widget` tool, the `/widgets` command, the row above the prompt,
 * the status line text, the prompt hint tail, the widget menu with its Show checkboxes and spacer rows, and the presses
 * on the row and the menu.
 *
 * @param on - The engine's hook registrar.
 */
export function register(on: On) {
  const run: Run = { batch: false, isCleared: false };
  const memory: Memory = { list: undefined, version: 0, chain: Promise.resolve(), carry: undefined };
  const restored: Restored = { hidden: false, order: false, enabled: false, spacers: false, separator: false, border: false };
  const reg: Reg = { tool: { isDone: false, isLogged: false }, command: { isDone: false, isLogged: false } };
  const status = newStatusState();

  on("session.start", async function onSessionStart($, e, next) {
    run.batch = e.isInteractive === false;

    await ensureRegistered(reg, regCallsOf($));

    await ensureRestored($, restored);

    if (!run.batch) {
      await runnerOf($, memory, status).start();
    }

    return next(e);
  });

  on("turn.complete", async function onTurnComplete($, e, next) {
    if (!run.batch) {
      await runnerOf($, memory, status).tick();
    }

    return next(e);
  });

  on("session.measure", async function onMeasure($, e, next) {
    if (!run.batch && (e.changed.includes("context") || e.changed.includes("rateLimits"))) {
      await runnerOf($, memory, status).tick();
    }

    return next(e);
  });

  on("session.end", async function onSessionEnd($, e, next) {
    if (e.reason === "clear") {
      memory.list = undefined;

      Object.assign(restored, { hidden: false, order: false, enabled: false, spacers: false, separator: false, border: false });

      run.isCleared = true;

      try {
        const list = await readWidgets($);

        if (list.length > 0 || memory.carry === undefined) {
          memory.carry = list;
        }
      } catch (error) {
        debug($, `keeping the widgets across /clear failed: ${messageOf(error)}`);
      }
    }

    return next(e);
  });

  on("turn.start", async function onTurnStart($, e, next) {
    if (!reg.tool.isDone || !reg.command.isDone) {
      await ensureRegistered(reg, regCallsOf($));
    }

    await ensureRestored($, restored);

    if (run.isCleared && !run.batch) {
      await afterClear($, memory, status, run);
    }

    return next(e);
  });

  on("tool.offer", { tool: SET_TOOL_FULL }, () => ({ isOffered: false }));

  on("tool.call", { tool: SET_TOOL_FULL }, async function onSetWidget($, e, next) {
    try {
      const parsed = parseSetInput(e, next.origin?.plugin);

      if ("error" in parsed) {
        return { deny: `${SET_TOOL}: ${String(parsed.error)}` };
      }

      return await saveWidget($, memory, parsed.widget);
    } catch (error) {
      debug($, `${SET_TOOL} failed: ${messageOf(error)}`);

      return { deny: `${SET_TOOL}: ${messageOf(error)}` };
    }
  });

  on("ui.render", { component: "AbovePrompt" }, async function onRenderRow($, e, next) {
    if (e.plugin !== "widget-space" || e.props.hasSurvey || run.batch) {
      return next(e);
    }

    let row: RenderElement | undefined;

    try {
      if ((await readEnabledPlaces($)).includes("toolbar")) {
        const ui = $.ui.resolve(e);

        const { items, border } = await read($, rowView);

        if (items.length > 0) {
          row = rowTree<RenderElement>(items, { text: (part) => ui.Text({ ...part.style, children: [part.text] }), button: (ref, label) => ui.Button({ key: rowKey(ref), label, onPress: () => debug($, `press reached the closure: ${ref}`) }), filler: () => ui.Box({ flexGrow: 1 }), row: (children) => ui.Box(border ? { flexDirection: "row", borderStyle: "round", borderDimColor: true, paddingX: 1, children } : { flexDirection: "row", children }) });
        }
      }
    } catch (error) {
      debug($, `drawing the row failed: ${messageOf(error)}`);
    }

    return row ?? next(e);
  });

  on("ui.render", { component: "StatusLine" }, async function onRenderStatus($, e, next) {
    if (run.batch) {
      return next(e);
    }

    let line: string | undefined;
    let split: ReturnType<typeof statusSplit>;
    let ui: ReturnType<EngineInterface["ui"]["resolve"]> | undefined;

    try {
      if ((await readEnabledPlaces($)).includes("statusbar")) {
        const view = await read($, statusView);

        line = view.line;

        split = e.props.maxRows === 0 ? undefined : view.split;

        ui = split === undefined ? undefined : $.ui.resolve(e);
      }
    } catch (error) {
      debug($, `drawing the status line failed: ${messageOf(error)}`);
    }

    if (line === undefined || e.props.maxRows === 0) {
      return next(e);
    }

    if (split === undefined || ui === undefined) {
      return next({ ...e, props: { ...e.props, text: e.props.text === null || e.props.text === "" ? line : `${e.props.text}\n${line}` } });
    }

    const top = await next(e);

    try {
      const { Box, Text } = ui;

      return statusTree<RenderElement>(top, split, { text: (part) => Text({ ...part.style, wrap: "truncate-end", children: [part.text] }), filler: () => Box({ flexGrow: 1 }), row: (children) => Box({ flexDirection: "row", children }), column: (children) => Box({ flexDirection: "column", children }) });
    } catch (error) {
      debug($, `drawing the status line failed: ${messageOf(error)}`);

      return top;
    }
  });

  on("ui.render", { component: "PromptHint" }, async function onRenderHint($, e, next) {
    if (run.batch) {
      return next(e);
    }

    let tail: string | undefined;

    try {
      tail = (await readEnabledPlaces($)).includes("infobar") ? await read($, hintView) : undefined;
    } catch (error) {
      debug($, `drawing the prompt hint failed: ${messageOf(error)}`);
    }

    if (tail === undefined) {
      return next(e);
    }

    return next({ ...e, props: { ...e.props, tail: `${e.props.tail ?? ""}${TAIL_GAP}${tail}` } });
  });

  on("ui.press", async function onPress($, e, next) {
    const key = readKey(e.element);

    if (key === undefined) {
      return next(e);
    }

    try {
      if (key.kind === "row") {
        await pressRow($, key.ref, memory);
      } else if (key.kind === "menu") {
        const place = spacerPlace(key.ref);

        await (place === undefined ? toggle($, key.ref) : switchSpacer($, place));
      } else if (key.kind === "tab") {
        await switchTab($, key.category);
      } else if (key.kind === "move") {
        await move($, key.ref, key.by);
      } else if (key.kind === "enable") {
        await switchEnabled($, key.category);
      } else if (key.kind === "separator") {
        await switchFlag($, "separator", readSeparator);
      } else if (key.kind === "border") {
        await switchFlag($, "border", readBorder);
      }
    } catch (error) {
      debug($, `handling the press on ${e.element} failed: ${messageOf(error)}`);
    }

    return { element: e.element };
  });

  on("command.run", { command: MENU_COMMAND }, async function onMenuCommand($) {
    if (run.batch) {
      return { text: MENU_BATCH_TEXT };
    }

    try {
      await $.ui.open({ id: MENU_ID, title: MENU_TITLE });
    } catch (error) {
      log($, `widget-space: opening the widget menu failed: ${messageOf(error)}`);
    }

    return {};
  });

  on("ui.render", { component: "Pane", requestId: MENU_ID }, async function onRenderMenu($, e, next) {
    try {
      const { Box, Text, Button } = $.ui.resolve(e);

      const { tab, items, separator, border } = await read($, menuView);

      const enabled = await readEnabledPlaces($);

      const closure = (what: string) => () => debug($, `press reached the closure: ${what}`);

      return paneTree<RenderElement>({ tab, items, enabled, separator, border }, { button: (props) => Button({ ...props, onPress: closure(props.key) }), note: (text) => Text({ dimColor: true, children: [text] }), row: (children) => Box({ flexDirection: "row", children }), column: (children) => Box({ flexDirection: "column", children }), cell: (width, child) => Box({ width, flexShrink: 0, children: [child] }), area: (title, children) => Box({ flexDirection: "column", borderStyle: "round", borderDimColor: true, paddingX: 1, children: title === undefined ? children : [Text({ bold: true, children: [title] }), ...children] }) });
    } catch (error) {
      debug($, `drawing the widget menu failed: ${messageOf(error)}`);

      return next(e);
    }
  });
}
