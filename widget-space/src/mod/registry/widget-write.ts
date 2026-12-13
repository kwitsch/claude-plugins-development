import type { EngineInterface } from "claude-code";
import { upsert } from "./registry.js";
import type { Widget } from "./registry.js";
import { SET_TOOL } from "../spec.js";

export type Memory = { list: ReadonlyArray<Widget> | undefined; version: number; chain: Promise<unknown> };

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

export function saveWidget($: EngineInterface, memory: Memory, widget: Widget) {
  const run = memory.chain.then(() => writeWidget($, memory, widget));

  memory.chain = run.then(
    () => undefined,
    () => undefined,
  );

  return run;
}
