import type { EngineInterface, McpToolName, On, RenderElement, RenderNode } from "claude-code";
import { rowTree, statusTree } from "./draw.js";
import { enableKey, flipEnabled, readEnabled } from "./layout/enabled.js";
import { CLOSE_KEY, menuKey, moveKey, readKey, rowKey, tabKey } from "./layout/keys.js";
import { CATEGORIES, isCategory, moveRef, readOrder } from "./layout/places.js";
import { flipSpacer, readSpacers, spacerPlace, withSpacers } from "./layout/spacer.js";
import { readHidden, refOf, toggleHidden, upsert } from "./registry.js";
import type { Widget } from "./registry.js";
import { MENU_COMMAND, MENU_ID, SET_SPEC, SET_TOOL, SET_TOOL_FULL } from "./spec.js";
import { newStatusState, statusRunner } from "./status/run.js";
import type { StatusState } from "./status/run.js";
import { clean, messageOf } from "./text.js";
import { parseSetInput } from "./validate.js";
import { hintText, menuItems, rowItems, statusSplit, statusText } from "./view.js";

const REASON_MAX = 200;

type Run = { batch: boolean };

type RegItem = { isDone: boolean; isLogged: boolean };

type Reg = { tool: RegItem; command: RegItem };

type Category = (typeof CATEGORIES)[number];

const tabLabel = (c: Category) => `${c[0].toUpperCase()}${c.slice(1)}`;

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

async function registerOne($: EngineInterface, item: RegItem, what: string, attempt: () => Promise<void>) {
  if (item.isDone) {
    return;
  }

  try {
    await attempt();

    item.isDone = true;
  } catch (error) {
    if (!item.isLogged) {
      item.isLogged = true;

      debug($, `registering ${what} failed, retrying at every turn start: ${messageOf(error)}`);
    }
  }
}

async function ensureRegistered($: EngineInterface, reg: Reg) {
  await registerOne($, reg.tool, `the ${SET_TOOL} tool`, async () => {
    await $.tool.register(SET_SPEC);
  });

  await registerOne($, reg.command, `/${MENU_COMMAND}`, async () => {
    await $.command.register({ name: MENU_COMMAND, description: MENU_DESCRIPTION, immediate: true });
  });
}

async function restoreKey($: EngineInterface, key: "hidden" | "order" | "enabled" | "spacers", apply: (stored: unknown) => Promise<void>) {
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

type Restored = { hidden: boolean; order: boolean; enabled: boolean; spacers: boolean };

async function ensureRestored($: EngineInterface, restored: Restored) {
  if (!restored.hidden) {
    restored.hidden = await restoreKey($, "hidden", async (v) => {
      await $.state.set({ plugin: "widget-space", key: "hidden" }, readHidden(v));
    });
  }

  if (!restored.order) {
    restored.order = await restoreKey($, "order", async (v) => {
      await $.state.set({ plugin: "widget-space", key: "order" }, readOrder(v));
    });
  }

  if (!restored.enabled) {
    restored.enabled = await restoreKey($, "enabled", async (v) => {
      await $.state.set({ plugin: "widget-space", key: "enabled" }, readEnabled(v));
    });
  }

  if (!restored.spacers) {
    restored.spacers = await restoreKey($, "spacers", async (v) => {
      await $.state.set({ plugin: "widget-space", key: "spacers" }, readSpacers(v));
    });
  }
}

type Memory = { list: ReadonlyArray<Widget> | undefined; version: number; chain: Promise<unknown> };

async function writeWidget($: EngineInterface, memory: Memory, widget: Widget) {
  if (memory.list === undefined) {
    const read = await $.state.get({ plugin: "widget-space", key: "widgets" });

    memory.list = read.value ?? [];

    memory.version = read.version;
  }

  const up = upsert(memory.list, widget);

  if ("error" in up) {
    return { deny: `${SET_TOOL}: ${String(up.error)}` };
  }

  const set = await $.state.set({ plugin: "widget-space", key: "widgets" }, up.list, { ifVersion: memory.version });

  if (!set.isSet) {
    memory.list = undefined;

    throw new Error("the widgets changed under the write, try again");
  }

  memory.list = up.list;

  memory.version = set.version;

  return { result: "ok" };
}

function saveWidget($: EngineInterface, memory: Memory, widget: Widget) {
  const run = memory.chain.then(() => writeWidget($, memory, widget));

  memory.chain = run.then(
    () => undefined,
    () => undefined,
  );

  return run;
}

function runnerOf($: EngineInterface, memory: Memory, status: StatusState) {
  return statusRunner(status, {
    cwd: () => $.session.cwd(),
    usage: () => $.session.usage(),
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

async function readOrderRefs($: EngineInterface) {
  return (await $.state.get({ plugin: "widget-space", key: "order" })).value ?? [];
}

async function readEnabledPlaces($: EngineInterface) {
  return readEnabled((await $.state.get({ plugin: "widget-space", key: "enabled" })).value);
}

async function readSpacerPlaces($: EngineInterface) {
  return readSpacers((await $.state.get({ plugin: "widget-space", key: "spacers" })).value);
}

async function readTab($: EngineInterface) {
  const tab: unknown = (await $.state.get({ plugin: "widget-space", key: "tab" })).value;

  return isCategory(tab) ? tab : "toolbar";
}

const isMcpName = (tool: string): tool is McpToolName => tool.startsWith("mcp__");

async function pressRow($: EngineInterface, ref: string) {
  const widget = (await readWidgets($)).find((w) => refOf(w) === ref);

  const hidden = await readHiddenRefs($);

  if (widget?.kind !== "button" || hidden.includes(ref) || !isMcpName(widget.press.tool)) {
    debug($, `a press on ${ref} found no shown button`);

    return;
  }

  try {
    const r = await $.tool.call({ ...widget.press.input, tool: widget.press.tool });

    if (r.deny !== undefined || r.isError === true) {
      log($, `widget-space: ${widget.title} failed: ${clean(r.deny ?? "the tool reported an error", REASON_MAX)}`);
    }
  } catch (error) {
    log($, `widget-space: ${widget.title} failed: ${clean(messageOf(error), REASON_MAX)}`);
  }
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

/**
 * Registers widget-space's hooks: the hidden `set_widget` tool, the `/widgets` command, the row above the prompt,
 * the status line text, the prompt hint tail, the widget menu with its Show checkboxes and spacer rows, and the presses
 * on the row and the menu.
 *
 * @param on - The engine's hook registrar.
 */
export function register(on: On) {
  const run: Run = { batch: false };
  const memory: Memory = { list: undefined, version: 0, chain: Promise.resolve() };
  const restored: Restored = { hidden: false, order: false, enabled: false, spacers: false };
  const reg: Reg = { tool: { isDone: false, isLogged: false }, command: { isDone: false, isLogged: false } };
  const status = newStatusState();

  on("session.start", async function onSessionStart($, e, next) {
    run.batch = e.isInteractive === false;

    await ensureRegistered($, reg);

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

  on("turn.start", async function onTurnStart($, e, next) {
    if (!reg.tool.isDone || !reg.command.isDone) {
      await ensureRegistered($, reg);
    }

    await ensureRestored($, restored);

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

        const items = rowItems(await readWidgets($), await readHiddenRefs($), await readOrderRefs($), await readSpacerPlaces($));

        if (items.length > 0) {
          row = rowTree<RenderElement>(items, { text: (part) => ui.Text({ ...part.style, children: [part.text] }), button: (ref, label) => ui.Button({ key: rowKey(ref), label, onPress: () => debug($, `press reached the closure: ${ref}`) }), filler: () => ui.Box({ flexGrow: 1 }), row: (children) => ui.Box({ flexDirection: "row", children }) });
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
        const [widgets, hidden, order] = [await readWidgets($), await readHiddenRefs($), await readOrderRefs($)];

        line = statusText(widgets, hidden, order);

        split = e.props.maxRows === 0 ? undefined : statusSplit(widgets, hidden, order, await readSpacerPlaces($));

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
      tail = (await readEnabledPlaces($)).includes("infobar") ? hintText(await readWidgets($), await readHiddenRefs($), await readOrderRefs($)) : undefined;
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
        await pressRow($, key.ref);
      } else if (key.kind === "menu") {
        const place = spacerPlace(key.ref);

        await (place === undefined ? toggle($, key.ref) : switchSpacer($, place));
      } else if (key.kind === "tab") {
        await switchTab($, key.category);
      } else if (key.kind === "move") {
        await move($, key.ref, key.by);
      } else if (key.kind === "enable") {
        await switchEnabled($, key.category);
      } else {
        await $.ui.close({ id: MENU_ID });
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

      const tab = await readTab($);

      const enabled = await readEnabledPlaces($);

      const closure = (what: string) => () => debug($, `press reached the closure: ${what}`);

      const tabs = Box({ flexDirection: "row", children: CATEGORIES.map((c) => (c === tab ? Button({ key: tabKey(c), label: tabLabel(c), variant: "primary", onPress: closure(c) }) : Button({ key: tabKey(c), label: tabLabel(c), dimColor: true, onPress: closure(c) }))) });

      const check = Button({ key: enableKey(tab), label: `${enabled.includes(tab) ? "✔️" : "✖️"} ${ENABLE_LABEL} ${tabLabel(tab)}`, onPress: closure(`enable ${tab}`) });

      const arrow = (ref: string, by: -1 | 1, isEdge: boolean) => {
        const label = by === -1 ? "↑" : "↓";

        return isEdge ? Button({ key: moveKey(ref, by), label, dimColor: true, onPress: closure(ref) }) : Button({ key: moveKey(ref, by), label, onPress: closure(ref) });
      };

      const items = menuItems(await readWidgets($), await readHiddenRefs($), await readOrderRefs($), tab, await readSpacerPlaces($));

      const rows: Array<RenderNode> = items.length === 0
        ? [Text({ dimColor: true, children: [NO_WIDGETS] })]
        : items.map((item) => Box({ flexDirection: "row", children: [Button({ key: menuKey(item.ref), label: item.label, onPress: closure(item.ref) }), arrow(item.ref, -1, item.isFirst), arrow(item.ref, 1, item.isLast)] }));

      return Box({ flexDirection: "column", children: [tabs, check, ...rows, Button({ key: CLOSE_KEY, label: "Close", role: "dismiss", onPress: closure("close") })] });
    } catch (error) {
      debug($, `drawing the widget menu failed: ${messageOf(error)}`);

      return next(e);
    }
  });
}
