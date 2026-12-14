import type { EngineInterface } from "claude-code";
import { SET_TOOL } from "../spec.js";
import { refOf, upsert } from "./registry.js";
import type { Widget } from "./registry.js";

/** The registry copy of the write chain: `carry` holds the widgets a `/clear` took out of `$.state`, until `reseedWidgets` writes them back. */
export type Memory = { list: ReadonlyArray<Widget> | undefined; version: number; chain: Promise<unknown>; carry: ReadonlyArray<Widget> | undefined };

type Checkbox = Extract<Widget, { kind: "checkbox" }>;

async function loadList($: EngineInterface, memory: Memory) {
  if (memory.list === undefined) {
    const read = await $.state.get({ plugin: "widget-space", key: "widgets" });

    memory.list = read.value ?? [];

    memory.version = read.version;
  }

  return memory.list;
}

async function writeWidget($: EngineInterface, memory: Memory, widget: Widget) {
  const list = await loadList($, memory);

  const up = upsert(list, widget);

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

async function writeChecked($: EngineInterface, memory: Memory, widget: Checkbox) {
  const res = await writeWidget($, memory, widget);

  if ("deny" in res) {
    throw new Error(String(res.deny));
  }
}

async function reseed($: EngineInterface, memory: Memory) {
  if (memory.carry === undefined) {
    return;
  }

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const read = await $.state.get({ plugin: "widget-space", key: "widgets" });

    const have = new Set((read.value ?? []).map((w) => refOf(w)));

    const missing = memory.carry.filter((w) => !have.has(refOf(w)));

    const set = missing.length === 0 ? { isSet: true } : await $.state.set({ plugin: "widget-space", key: "widgets" }, [...missing, ...(read.value ?? [])], { ifVersion: read.version });

    if (set.isSet) {
      memory.list = undefined;

      memory.carry = undefined;

      return;
    }
  }

  throw new Error("the widgets changed under the reseed three times");
}

function chained<T>(memory: Memory, step: () => Promise<T>) {
  const run = memory.chain.then(step);

  memory.chain = run.then(
    () => undefined,
    () => undefined,
  );

  return run;
}

export const saveWidget = ($: EngineInterface, memory: Memory, widget: Widget) => chained(memory, () => writeWidget($, memory, widget));

/**
 * Writes the widgets a `/clear` took out of `$.state` back, those a plugin has not registered again since. A no-op without `carry`; a failure keeps `carry` for the next try.
 *
 * @param $ - The engine.
 * @param memory - The write chain's state.
 * @returns A promise that settles when the write is done.
 */
export const reseedWidgets = ($: EngineInterface, memory: Memory) => chained(memory, () => reseed($, memory));

/**
 * Flips one checkbox's `checked` inside the write chain: the new value is decided from the chain's copy, so two presses each flip once. The entry is written through the same compare-and-set as every registration.
 *
 * @param $ - The engine.
 * @param memory - The write chain's state.
 * @param ref - The checkbox's ref (`<plugin>/<id>`).
 * @returns The entry object that was written, or undefined when the ref is missing or no checkbox. Rejects when the write is denied or misses the compare-and-set.
 */
export const flipChecked = ($: EngineInterface, memory: Memory, ref: string) =>
  chained(memory, async () => {
    const list = await loadList($, memory);

    const entry = list.find((w) => refOf(w) === ref);

    if (entry?.kind !== "checkbox") {
      return undefined;
    }

    const after: Checkbox = { ...entry, checked: !entry.checked };

    await writeChecked($, memory, after);

    return after;
  });

// WARNING: identity relies on upsert placing the written object into memory.list by reference (list.map((w, i) => (i === at ? widget : w))); a change that copies entries on write breaks restoreChecked.
/**
 * Writes a flipped checkbox's previous value back, but only while the chain's copy still holds that very entry object: an owner re-registration, a later flip, a removal or a compare-and-set re-seed all replace it, and then the restore is skipped.
 *
 * @param $ - The engine.
 * @param memory - The write chain's state.
 * @param flipped - The entry `flipChecked` resolved.
 * @returns The restored entry, or undefined when the entry was replaced meanwhile. Rejects when the write is denied or misses the compare-and-set.
 */
export const restoreChecked = ($: EngineInterface, memory: Memory, flipped: Checkbox) =>
  chained(memory, async () => {
    const list = await loadList($, memory);

    const entry = list.find((w) => refOf(w) === refOf(flipped));

    if (entry !== flipped) {
      return undefined;
    }

    const back: Checkbox = { ...flipped, checked: !flipped.checked };

    await writeChecked($, memory, back);

    return back;
  });
