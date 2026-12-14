import { isCategory } from "../layout/places.js";
import { COLORS } from "../spec.js";
import { clean } from "../text.js";
import { isObject, isPlainObject } from "./json.js";
import type { Json, JsonObject } from "./json.js";
import { MAX_INPUT_JSON, MAX_LABEL, MAX_PARTS, MAX_TEXT, MAX_TITLE } from "./limits.js";
import type { Widget, WidgetPart } from "./registry.js";

const ID = /^[a-z0-9][a-z0-9-]{0,31}$/;

const TOOL = /^mcp__[A-Za-z0-9_-]+__[A-Za-z0-9_-]+$/;

const RESERVED_INPUT_KEYS = ["tool", "tool_use_id", "consent", "agentId", "requestMeta"];

const RESERVED_ON_CHANGED_KEYS = [...RESERVED_INPUT_KEYS, "checked"];

const NOT_PLUGINS = new Set(["", "widget-space", "engine", "client"]);

const isColorOrNone = (v: Json | undefined): v is WidgetPart["color"] => v === undefined || COLORS.some((c) => c === v);

const isFlagOrNone = (v: Json | undefined): v is boolean | undefined => v === undefined || typeof v === "boolean";

function parsePart(item: Json) {
  if (!isObject(item)) {
    return { error: "each part must be an object with a text string" };
  }

  const text = item["text"];
  const color = item["color"];
  const bold = item["bold"];
  const dim = item["dim"];

  if (typeof text !== "string") {
    return { error: "each part must be an object with a text string" };
  }

  if (!isColorOrNone(color)) {
    return { error: `color must be one of ${COLORS.join(", ")}` };
  }

  if (!isFlagOrNone(bold) || !isFlagOrNone(dim)) {
    return { error: "bold and dim must be booleans" };
  }

  const part: WidgetPart = { text: clean(text, MAX_TEXT) };

  if (color !== undefined) {
    part.color = color;
  }

  if (bold !== undefined) {
    part.bold = bold;
  }

  if (dim !== undefined) {
    part.dim = dim;
  }

  return { part };
}

function parseParts(raw: Json | undefined) {
  if (!Array.isArray(raw) || raw.length > MAX_PARTS) {
    return { error: `parts must be an array of at most ${MAX_PARTS} objects` };
  }

  const parts: Array<WidgetPart> = [];

  for (const item of raw) {
    const read = parsePart(item);

    if ("error" in read) {
      return { error: String(read.error) };
    }

    if (read.part.text !== "") {
      parts.push(read.part);
    }
  }

  return { parts };
}

function parseInput(input: Json | undefined, field: "press" | "onChanged") {
  const reserved = field === "press" ? RESERVED_INPUT_KEYS : RESERVED_ON_CHANGED_KEYS;

  if (!isPlainObject(input) || reserved.some((k) => Object.hasOwn(input, k))) {
    return { error: field === "press" ? "press.input must be a plain object without a tool key" : "onChanged.input must be a plain object without a tool or checked key" };
  }

  let copy: unknown;

  try {
    const json = JSON.stringify(input);

    if (json.length > MAX_INPUT_JSON) {
      return { error: `${field}.input must be at most ${MAX_INPUT_JSON} characters of JSON` };
    }

    copy = JSON.parse(json);
  } catch {
    return { error: `${field}.input must be JSON data` };
  }

  return isObject(copy) ? { input: copy } : { error: `${field}.input must be JSON data` };
}

function parseLabel(f: JsonObject) {
  const raw = f["label"];
  const label = typeof raw === "string" ? clean(raw, MAX_LABEL) : "";

  return label === "" ? { error: "label must be a non-empty string" } : { label };
}

function parseCall(f: JsonObject, owner: string, field: "press" | "onChanged") {
  const call = f[field];

  if (!isObject(call)) {
    return { error: `${field} must be an object with a tool` };
  }

  const tool = call["tool"];

  const prefix = `mcp__${owner}__`;

  if (typeof tool !== "string" || !TOOL.test(tool) || owner.includes("__") || owner.endsWith("_") || !tool.startsWith(prefix) || !/^[A-Za-z0-9](?:[A-Za-z0-9_-]*)$/.test(tool.slice(prefix.length)) || tool.slice(prefix.length).includes("__")) {
    return { error: `${field}.tool must be a tool of the calling plugin: mcp__${owner}__<name>` };
  }

  if (call["input"] === undefined) {
    return { call: { tool } };
  }

  const read = parseInput(call["input"], field);

  if ("error" in read) {
    return { error: String(read.error) };
  }

  return { call: { tool, input: read.input } };
}

function parseButton(f: JsonObject, owner: string) {
  const label = parseLabel(f);

  if ("error" in label) {
    return { error: String(label.error) };
  }

  const read = parseCall(f, owner, "press");

  if ("error" in read) {
    return { error: String(read.error) };
  }

  return { label: label.label, press: read.call };
}

function parseCheckbox(f: JsonObject, owner: string) {
  const label = parseLabel(f);

  if ("error" in label) {
    return { error: String(label.error) };
  }

  const checked = f["checked"];

  if (typeof checked !== "boolean") {
    return { error: "checked must be a boolean" };
  }

  const read = parseCall(f, owner, "onChanged");

  if ("error" in read) {
    return { error: String(read.error) };
  }

  return { label: label.label, checked, onChanged: read.call };
}

function parseInfo(f: JsonObject) {
  const raw = f["text"];

  if (typeof raw !== "string") {
    return { error: "text must be a string" };
  }

  return { text: clean(raw, MAX_TEXT) };
}

/**
 * Reads a `set_widget` call: the input fields at the top level of the `tool.call` event, and the calling plugin.
 * The checks run in this order: owner, object, id, title, category, kind for the category, kind body. Unknown fields
 * and the fields of the other kinds are dropped; texts are cleaned and cut.
 *
 * @param e - The `tool.call` event.
 * @param owner - `next.origin.plugin` of the call; undefined, the engine, a client or a settings hook is no plugin.
 * @returns `{ widget }`, or `{ error }` with the reason.
 */
export function parseSetInput(e: unknown, owner: string | undefined) {
  if (owner === undefined || NOT_PLUGINS.has(owner) || owner.startsWith("hook:")) {
    return { error: "only plugins can set widgets" };
  }

  if (!isObject(e)) {
    return { error: "the input must be an object" };
  }

  const id = e["id"];

  if (typeof id !== "string" || !ID.test(id)) {
    return { error: "id must match ^[a-z0-9][a-z0-9-]{0,31}$" };
  }

  const rawTitle = e["title"];
  const title = typeof rawTitle === "string" ? clean(rawTitle, MAX_TITLE) : "";

  if (title === "") {
    return { error: "title must be a non-empty string" };
  }

  const category = e["category"];

  if (!isCategory(category)) {
    return { error: "category must be toolbar, statusbar or infobar" };
  }

  const kind = e["kind"];

  if (category === "infobar") {
    if (kind !== "infotext") {
      return { error: "kind must be infotext in infobar" };
    }

    const read = parseInfo(e);

    if ("error" in read) {
      return { error: String(read.error) };
    }

    const widget: Widget = { plugin: owner, id, title, category, kind: "infotext", text: read.text };

    return { widget };
  }

  if (category === "toolbar" && kind === "button") {
    const read = parseButton(e, owner);

    if ("error" in read) {
      return { error: String(read.error) };
    }

    const widget: Widget = { plugin: owner, id, title, category, kind: "button", label: read.label, press: read.press };

    return { widget };
  }

  if (category === "toolbar" && kind === "checkbox") {
    const read = parseCheckbox(e, owner);

    if ("error" in read) {
      return { error: String(read.error) };
    }

    const widget: Widget = { plugin: owner, id, title, category, kind: "checkbox", label: read.label, checked: read.checked, onChanged: read.onChanged };

    return { widget };
  }

  if (kind !== "statustext") {
    return { error: category === "toolbar" ? "kind must be statustext, button or checkbox in toolbar" : "kind must be statustext in statusbar" };
  }

  const parsed = parseParts(e["parts"]);

  if ("error" in parsed) {
    return { error: String(parsed.error) };
  }

  const widget: Widget = { plugin: owner, id, title, category, kind: "statustext", parts: parsed.parts };

  return { widget };
}
