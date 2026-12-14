import { clean, messageOf } from "../text.js";
import type { JsonObject } from "./json.js";
import { refOf } from "./registry.js";
import type { Widget } from "./registry.js";

const REASON_MAX = 200;

const pending = new Set<string>();

type Checkbox = Extract<Widget, { kind: "checkbox" }>;

/** What a press needs from the engine, as closures: the registry and hidden reads, the chain's flip and restore, the in-frame tool call and the two log levels. */
export type PressIo = {
  widgets: () => Promise<ReadonlyArray<Widget>>;
  hidden: () => Promise<ReadonlyArray<string>>;
  flip: (ref: string) => Promise<Checkbox | undefined>;
  restore: (flipped: Checkbox) => Promise<Checkbox | undefined>;
  call: (tool: string, input: JsonObject) => Promise<{ deny?: string | undefined; isError?: boolean | undefined }>;
  log: (text: string) => void;
  debug: (text: string) => void;
};

const failedLine = (title: string, reason: string) => `widget-space: ${title} failed: ${clean(reason, REASON_MAX)}`;

function callOf(widget: Widget | undefined) {
  if (widget?.kind === "button") {
    return widget.press;
  }

  return widget?.kind === "checkbox" ? widget.onChanged : undefined;
}

async function attempt(io: PressIo, tool: string, input: JsonObject) {
  try {
    const r = await io.call(tool, input);

    return r.deny !== undefined || r.isError === true ? (r.deny ?? "the tool reported an error") : undefined;
  } catch (error) {
    return messageOf(error);
  }
}

async function pressCheckbox(io: PressIo, widget: Checkbox, ref: string) {
  let after: Checkbox | undefined;

  try {
    after = await io.flip(ref);
  } catch (error) {
    io.log(failedLine(widget.title, messageOf(error)));

    return;
  }

  if (after === undefined) {
    io.debug(`the checkbox ${ref} is gone, nothing flipped`);

    return;
  }

  const failure = await attempt(io, after.onChanged.tool, { ...after.onChanged.input, checked: after.checked });

  if (failure === undefined) {
    return;
  }

  try {
    const restored = await io.restore(after);

    if (restored === undefined) {
      io.debug(`the checkbox ${ref} changed during the call, the restore is skipped`);
    }
  } catch (error) {
    io.debug(`restoring ${ref} failed: ${messageOf(error)}`);
  }

  io.log(failedLine(after.title, failure));
}

/**
 * Runs a press on a toolbar row. A shown button calls its `press` tool; a shown checkbox is flipped in the write chain (the row redraws at once), then its `onChanged` tool is called with `{ ...input, checked: <new state> }`, and a denied, failed or rejected call restores the previous value unless the entry was replaced meanwhile. A press on a checkbox whose owner call is still running is ignored (a debug line), so flips, calls and restores of one checkbox never overlap. A failure is the transcript line `widget-space: <title> failed: <reason cut to 200>`; a missing, hidden or other widget is a debug line.
 *
 * @param io - The engine closures.
 * @param ref - The widget's ref (`<plugin>/<id>`).
 * @returns A promise that settles when the press is handled; it never rejects for a failed call.
 */
export async function pressWidget(io: PressIo, ref: string) {
  const widget = (await io.widgets()).find((w) => refOf(w) === ref);

  const hidden = await io.hidden();

  const call = callOf(widget);

  if (widget === undefined || call === undefined || hidden.includes(ref) || !call.tool.startsWith("mcp__")) {
    io.debug(`a press on ${ref} found no shown button or checkbox`);

    return;
  }

  if (widget.kind === "checkbox") {
    if (pending.has(ref)) {
      io.debug(`a press on ${ref} is ignored, its owner call is still running`);

      return;
    }

    pending.add(ref);

    try {
      await pressCheckbox(io, widget, ref);
    } finally {
      pending.delete(ref);
    }

    return;
  }

  if (widget.kind === "button") {
    const failure = await attempt(io, widget.press.tool, widget.press.input ?? {});

    if (failure !== undefined) {
      io.log(failedLine(widget.title, failure));
    }
  }
}
