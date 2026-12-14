import { describe, expect, it } from "vitest";
import type { JsonObject } from "./json.js";
import { MAX_INPUT_JSON, MAX_LABEL, MAX_PARTS, MAX_TEXT, MAX_TITLE } from "./limits.js";
import { parseSetInput } from "./validate.js";

const button = (over: JsonObject = {}) => ({ tool: "mcp__widget-space__set_widget", id: "headless", title: "Headless", category: "toolbar", kind: "button", label: "Headless ✔️", press: { tool: "mcp__decide__headless", input: { mode: "off" } }, ...over });

const checkbox = (over: JsonObject = {}) => ({ tool: "mcp__widget-space__set_widget", id: "headless", title: "Headless", category: "toolbar", kind: "checkbox", label: "Headless", checked: false, onChanged: { tool: "mcp__decide__headless", input: { mode: "off" } }, ...over });

const NO_CHECKED = { tool: "mcp__widget-space__set_widget", id: "headless", title: "Headless", category: "toolbar", kind: "checkbox", label: "Headless", onChanged: { tool: "mcp__decide__headless" } };

const circularInput = (): JsonObject => {
  const loop: JsonObject = {};

  loop["self"] = loop;

  return loop;
};

const status = (over: JsonObject = {}) => ({ tool: "mcp__widget-space__set_widget", id: "effort", title: "Effort band", category: "toolbar", kind: "statustext", parts: [{ text: "low ", color: "blue", bold: true }, { text: "high", dim: true }], ...over });

const info = (over: JsonObject = {}) => ({ tool: "mcp__widget-space__set_widget", id: "mode", title: "Mode", category: "infobar", kind: "infotext", text: "plan mode", ...over });

const NO_CATEGORY = { tool: "mcp__widget-space__set_widget", id: "effort", title: "Effort band", kind: "statustext", parts: [] };

const parts = (n: number) => Array.from({ length: n }, () => ({ text: "x" }));

const inputOfJsonLength = (n: number) => ({ k: "x".repeat(n - 8) });

describe("parseSetInput accepts", () => {
  it("a button of the caller's own tool", () => {
    expect(parseSetInput(button(), "decide")).toEqual({ widget: { plugin: "decide", id: "headless", title: "Headless", category: "toolbar", kind: "button", label: "Headless ✔️", press: { tool: "mcp__decide__headless", input: { mode: "off" } } } });
  });

  it("a button without input", () => {
    expect(parseSetInput(button({ press: { tool: "mcp__decide__headless" } }), "decide")).toEqual({ widget: { plugin: "decide", id: "headless", title: "Headless", category: "toolbar", kind: "button", label: "Headless ✔️", press: { tool: "mcp__decide__headless" } } });
  });

  it("a statustext with its styles, dropping fields of the other kinds", () => {
    expect(parseSetInput(status({ label: "x", press: { tool: "mcp__jevfort__x" }, text: "t" }), "jevfort")).toEqual({ widget: { plugin: "jevfort", id: "effort", title: "Effort band", category: "toolbar", kind: "statustext", parts: [{ text: "low ", color: "blue", bold: true }, { text: "high", dim: true }] } });
  });

  it("a statustext in the status line", () => {
    expect(parseSetInput(status({ category: "statusbar" }), "jevfort")).toEqual({ widget: { plugin: "jevfort", id: "effort", title: "Effort band", category: "statusbar", kind: "statustext", parts: [{ text: "low ", color: "blue", bold: true }, { text: "high", dim: true }] } });
  });

  it("an infotext in the prompt hint, dropping fields of the other kinds", () => {
    expect(parseSetInput(info({ parts: [{ text: "x" }], label: "x" }), "taskflow")).toEqual({ widget: { plugin: "taskflow", id: "mode", title: "Mode", category: "infobar", kind: "infotext", text: "plan mode" } });
  });

  it("an empty infotext, and cleans an infotext's control characters", () => {
    expect(parseSetInput(info({ text: "" }), "taskflow")).toMatchObject({ widget: { text: "" } });
    expect(parseSetInput(info({ text: "a\nb\u001bc" }), "taskflow")).toMatchObject({ widget: { text: "a b c" } });
  });

  it("a statustext with zero parts, and drops parts whose cleaned text is empty", () => {
    expect(parseSetInput(status({ parts: [] }), "jevfort")).toMatchObject({ widget: { parts: [] } });
    expect(parseSetInput(status({ parts: [{ text: "" }, { text: "a" }] }), "jevfort")).toMatchObject({ widget: { parts: [{ text: "a" }] } });
  });

  it("each of the nine colors", () => {
    for (const color of ["black", "red", "green", "yellow", "blue", "magenta", "cyan", "white", "gray"]) {
      expect(parseSetInput(status({ parts: [{ text: "a", color }] }), "jevfort")).toMatchObject({ widget: { parts: [{ text: "a", color }] } });
    }
  });

  it("a plugin's own spacer-like id, which stays under the plugin's ref", () => {
    expect(parseSetInput(status({ id: "toolbar-spacer" }), "jevfort")).toMatchObject({ widget: { plugin: "jevfort", id: "toolbar-spacer" } });
    expect(parseSetInput(status({ id: "statusbar-spacer", category: "statusbar" }), "jevfort")).toMatchObject({ widget: { plugin: "jevfort", id: "statusbar-spacer" } });
  });

  it("a checkbox of the caller's own tool, in both states", () => {
    expect(parseSetInput(checkbox({ checked: true }), "decide")).toEqual({ widget: { plugin: "decide", id: "headless", title: "Headless", category: "toolbar", kind: "checkbox", label: "Headless", checked: true, onChanged: { tool: "mcp__decide__headless", input: { mode: "off" } } } });
    expect(parseSetInput(checkbox({ checked: false }), "decide")).toEqual({ widget: { plugin: "decide", id: "headless", title: "Headless", category: "toolbar", kind: "checkbox", label: "Headless", checked: false, onChanged: { tool: "mcp__decide__headless", input: { mode: "off" } } } });
  });

  it("a checkbox without input, dropping fields of the other kinds", () => {
    expect(parseSetInput(checkbox({ onChanged: { tool: "mcp__decide__headless" }, press: { tool: "mcp__other__x" }, parts: [{ text: "x" }], text: "t" }), "decide")).toEqual({ widget: { plugin: "decide", id: "headless", title: "Headless", category: "toolbar", kind: "checkbox", label: "Headless", checked: false, onChanged: { tool: "mcp__decide__headless" } } });
  });

  it("a button whose press input has a checked key (checked is reserved only for onChanged)", () => {
    expect(parseSetInput(button({ press: { tool: "mcp__decide__headless", input: { checked: true } } }), "decide")).toMatchObject({ widget: { press: { input: { checked: true } } } });
  });
});

describe("parseSetInput caps", () => {
  it(`keeps ${MAX_PARTS} parts and refuses ${MAX_PARTS + 1}`, () => {
    expect(MAX_PARTS).toBe(16);
    expect(parseSetInput(status({ parts: parts(16) }), "jevfort")).toMatchObject({ widget: { parts: parts(16) } });
    expect(parseSetInput(status({ parts: parts(17) }), "jevfort")).toEqual({ error: "parts must be an array of at most 16 objects" });
  });

  it(`keeps ${MAX_TEXT} code points of a part and cuts ${MAX_TEXT + 1}`, () => {
    expect(MAX_TEXT).toBe(80);
    expect(parseSetInput(status({ parts: [{ text: "a".repeat(80) }] }), "jevfort")).toMatchObject({ widget: { parts: [{ text: "a".repeat(80) }] } });
    expect(parseSetInput(status({ parts: [{ text: "a".repeat(81) }] }), "jevfort")).toMatchObject({ widget: { parts: [{ text: "a".repeat(80) }] } });
  });

  it(`keeps ${MAX_TEXT} code points of an infotext and cuts ${MAX_TEXT + 1}`, () => {
    expect(parseSetInput(info({ text: "i".repeat(80) }), "taskflow")).toMatchObject({ widget: { text: "i".repeat(80) } });
    expect(parseSetInput(info({ text: "i".repeat(81) }), "taskflow")).toMatchObject({ widget: { text: "i".repeat(80) } });
  });

  it(`keeps ${MAX_TITLE} code points of a title and cuts ${MAX_TITLE + 1}`, () => {
    expect(MAX_TITLE).toBe(40);
    expect(parseSetInput(button({ title: "t".repeat(40) }), "decide")).toMatchObject({ widget: { title: "t".repeat(40) } });
    expect(parseSetInput(button({ title: "t".repeat(41) }), "decide")).toMatchObject({ widget: { title: "t".repeat(40) } });
  });

  it(`keeps ${MAX_LABEL} code points of a label and cuts ${MAX_LABEL + 1}`, () => {
    expect(MAX_LABEL).toBe(40);
    expect(parseSetInput(button({ label: "l".repeat(40) }), "decide")).toMatchObject({ widget: { label: "l".repeat(40) } });
    expect(parseSetInput(button({ label: "l".repeat(41) }), "decide")).toMatchObject({ widget: { label: "l".repeat(40) } });
  });

  it(`accepts ${MAX_INPUT_JSON} characters of input JSON and refuses ${MAX_INPUT_JSON + 1}`, () => {
    expect(MAX_INPUT_JSON).toBe(4096);
    expect(JSON.stringify(inputOfJsonLength(4096))).toHaveLength(4096);
    expect(parseSetInput(button({ press: { tool: "mcp__decide__headless", input: inputOfJsonLength(4096) } }), "decide")).toMatchObject({ widget: { press: { input: inputOfJsonLength(4096) } } });
    expect(parseSetInput(button({ press: { tool: "mcp__decide__headless", input: inputOfJsonLength(4097) } }), "decide")).toEqual({ error: "press.input must be at most 4096 characters of JSON" });
  });

  it(`keeps ${MAX_LABEL} code points of a checkbox label and cuts ${MAX_LABEL + 1}`, () => {
    expect(parseSetInput(checkbox({ label: "l".repeat(40) }), "decide")).toMatchObject({ widget: { label: "l".repeat(40) } });
    expect(parseSetInput(checkbox({ label: "l".repeat(41) }), "decide")).toMatchObject({ widget: { label: "l".repeat(40) } });
  });

  it(`accepts ${MAX_INPUT_JSON} characters of onChanged input JSON and refuses ${MAX_INPUT_JSON + 1}`, () => {
    expect(parseSetInput(checkbox({ onChanged: { tool: "mcp__decide__headless", input: inputOfJsonLength(4096) } }), "decide")).toMatchObject({ widget: { onChanged: { input: inputOfJsonLength(4096) } } });
    expect(parseSetInput(checkbox({ onChanged: { tool: "mcp__decide__headless", input: inputOfJsonLength(4097) } }), "decide")).toEqual({ error: "onChanged.input must be at most 4096 characters of JSON" });
  });
});

describe("parseSetInput refuses", () => {
  const rows: Array<[string, unknown, string | undefined, string]> = [
    ["a call without an owner", button(), undefined, "only plugins can set widgets"],
    ["a call with an empty owner", button(), "", "only plugins can set widgets"],
    ["a call from widget-space itself", button(), "widget-space", "only plugins can set widgets"],
    ["a call from the engine (a model call)", button(), "engine", "only plugins can set widgets"],
    ["a call from a settings hook", button(), "hook:PreToolUse", "only plugins can set widgets"],
    ["an input that is no object", "x", "decide", "the input must be an object"],
    ["an id with an upper-case letter", button({ id: "Headless" }), "decide", "id must match ^[a-z0-9][a-z0-9-]{0,31}$"],
    ["an id starting with a dash", button({ id: "-x" }), "decide", "id must match ^[a-z0-9][a-z0-9-]{0,31}$"],
    ["an id of 33 characters", button({ id: "a".repeat(33) }), "decide", "id must match ^[a-z0-9][a-z0-9-]{0,31}$"],
    ["an id that is no string", button({ id: 3 }), "decide", "id must match ^[a-z0-9][a-z0-9-]{0,31}$"],
    ["an empty title", button({ title: "" }), "decide", "title must be a non-empty string"],
    ["a title that is no string", button({ title: 1 }), "decide", "title must be a non-empty string"],
    ["a call without a category", NO_CATEGORY, "jevfort", "category must be toolbar, statusbar or infobar"],
    ["an unknown category", status({ category: "Footer" }), "jevfort", "category must be toolbar, statusbar or infobar"],
    ["an old category name", status({ category: "AbovePrompt" }), "jevfort", "category must be toolbar, statusbar or infobar"],
    ["a category with an upper-case first letter", status({ category: "Statusbar" }), "jevfort", "category must be toolbar, statusbar or infobar"],
    ["an unknown kind in toolbar", button({ kind: "slider" }), "decide", "kind must be statustext, button or checkbox in toolbar"],
    ["an infotext in toolbar", info({ category: "toolbar" }), "taskflow", "kind must be statustext, button or checkbox in toolbar"],
    ["a button in statusbar", button({ category: "statusbar" }), "decide", "kind must be statustext in statusbar"],
    ["an infotext in statusbar", info({ category: "statusbar" }), "taskflow", "kind must be statustext in statusbar"],
    ["a statustext in infobar", status({ category: "infobar" }), "jevfort", "kind must be infotext in infobar"],
    ["a button in infobar", button({ category: "infobar" }), "decide", "kind must be infotext in infobar"],
    ["an infotext without text", info({ text: null }), "taskflow", "text must be a string"],
    ["an infotext whose text is no string", info({ text: 3 }), "taskflow", "text must be a string"],
    ["parts that are no array", status({ parts: "low" }), "jevfort", "parts must be an array of at most 16 objects"],
    ["a part that is no object", status({ parts: ["low"] }), "jevfort", "each part must be an object with a text string"],
    ["a part without text", status({ parts: [{ color: "blue" }] }), "jevfort", "each part must be an object with a text string"],
    ["a color outside the enum", status({ parts: [{ text: "a", color: "purple" }] }), "jevfort", "color must be one of black, red, green, yellow, blue, magenta, cyan, white, gray"],
    ["a hex color", status({ parts: [{ text: "a", color: "#ff0000" }] }), "jevfort", "color must be one of black, red, green, yellow, blue, magenta, cyan, white, gray"],
    ["a bold that is no boolean", status({ parts: [{ text: "a", bold: "yes" }] }), "jevfort", "bold and dim must be booleans"],
    ["a dim that is no boolean", status({ parts: [{ text: "a", dim: 1 }] }), "jevfort", "bold and dim must be booleans"],
    ["an empty label", button({ label: "" }), "decide", "label must be a non-empty string"],
    ["a missing label", button({ label: null }), "decide", "label must be a non-empty string"],
    ["a missing press", button({ press: null }), "decide", "press must be an object with a tool"],
    ["another plugin's tool", button({ press: { tool: "mcp__other__x" } }), "decide", "press.tool must be a tool of the calling plugin: mcp__decide__<name>"],
    ["a built-in tool", button({ press: { tool: "Bash" } }), "decide", "press.tool must be a tool of the calling plugin: mcp__decide__<name>"],
    ["the own prefix without a name", button({ press: { tool: "mcp__decide__" } }), "decide", "press.tool must be a tool of the calling plugin: mcp__decide__<name>"],
    ["an input with a tool key", button({ press: { tool: "mcp__decide__headless", input: { tool: "Bash" } } }), "decide", "press.input must be a plain object without a tool key"],
    ["an input with a consent key", button({ press: { tool: "mcp__decide__headless", input: { consent: "yes" } } }), "decide", "press.input must be a plain object without a tool key"],
    ["an input with a tool_use_id key", button({ press: { tool: "mcp__decide__headless", input: { tool_use_id: "x" } } }), "decide", "press.input must be a plain object without a tool key"],
    ["an input with an agentId key", button({ press: { tool: "mcp__decide__headless", input: { agentId: "x" } } }), "decide", "press.input must be a plain object without a tool key"],
    ["an input with a requestMeta key", button({ press: { tool: "mcp__decide__headless", input: { requestMeta: {} } } }), "decide", "press.input must be a plain object without a tool key"],
    ["a tool of a server named owner__x", button({ press: { tool: "mcp__decide__x__run" } }), "decide", "press.tool must be a tool of the calling plugin: mcp__decide__<name>"],
    ["a tool name that starts with an underscore", button({ press: { tool: "mcp__decide___x" } }), "decide", "press.tool must be a tool of the calling plugin: mcp__decide__<name>"],
    ["an owner that ends with an underscore", button({ press: { tool: "mcp__a___b" } }), "a_", "press.tool must be a tool of the calling plugin: mcp__a___<name>"],
    ["an input that is an array", button({ press: { tool: "mcp__decide__headless", input: ["off"] } }), "decide", "press.input must be a plain object without a tool key"],
    ["a spacer kind in toolbar", status({ kind: "spacer" }), "jevfort", "kind must be statustext, button or checkbox in toolbar"],
    ["a spacer kind in statusbar", status({ kind: "spacer", category: "statusbar" }), "jevfort", "kind must be statustext in statusbar"],
    ["a spacer kind in infobar", info({ kind: "spacer" }), "taskflow", "kind must be infotext in infobar"],
    ["the toolbar spacer's id from widget-space itself", status({ id: "toolbar-spacer" }), "widget-space", "only plugins can set widgets"],
    ["the statusbar spacer's id from widget-space itself", status({ id: "statusbar-spacer", category: "statusbar" }), "widget-space", "only plugins can set widgets"],
    ["a missing checked", NO_CHECKED, "decide", "checked must be a boolean"],
    ["a null checked", checkbox({ checked: null }), "decide", "checked must be a boolean"],
    ["a string checked", checkbox({ checked: "true" }), "decide", "checked must be a boolean"],
    ["a number checked", checkbox({ checked: 1 }), "decide", "checked must be a boolean"],
    ["an empty checkbox label", checkbox({ label: "" }), "decide", "label must be a non-empty string"],
    ["an empty label before a missing checked", { ...NO_CHECKED, label: "" }, "decide", "label must be a non-empty string"],
    ["a missing onChanged", checkbox({ onChanged: null }), "decide", "onChanged must be an object with a tool"],
    ["an onChanged that is no object", checkbox({ onChanged: "x" }), "decide", "onChanged must be an object with a tool"],
    ["a foreign onChanged tool", checkbox({ onChanged: { tool: "mcp__other__x" } }), "decide", "onChanged.tool must be a tool of the calling plugin: mcp__decide__<name>"],
    ["a built-in onChanged tool", checkbox({ onChanged: { tool: "Bash" } }), "decide", "onChanged.tool must be a tool of the calling plugin: mcp__decide__<name>"],
    ["an onChanged tool name with a double underscore", checkbox({ onChanged: { tool: "mcp__decide__x__run" } }), "decide", "onChanged.tool must be a tool of the calling plugin: mcp__decide__<name>"],
    ["an onChanged input that is an array", checkbox({ onChanged: { tool: "mcp__decide__headless", input: ["off"] } }), "decide", "onChanged.input must be a plain object without a tool or checked key"],
    ["an onChanged input with a tool key", checkbox({ onChanged: { tool: "mcp__decide__headless", input: { tool: "Bash" } } }), "decide", "onChanged.input must be a plain object without a tool or checked key"],
    ["an onChanged input with a checked key", checkbox({ onChanged: { tool: "mcp__decide__headless", input: { checked: true } } }), "decide", "onChanged.input must be a plain object without a tool or checked key"],
    ["an onChanged input with a consent key", checkbox({ onChanged: { tool: "mcp__decide__headless", input: { consent: "yes" } } }), "decide", "onChanged.input must be a plain object without a tool or checked key"],
    ["an oversized onChanged input", checkbox({ onChanged: { tool: "mcp__decide__headless", input: inputOfJsonLength(4097) } }), "decide", "onChanged.input must be at most 4096 characters of JSON"],
    ["an onChanged input that is no JSON", checkbox({ onChanged: { tool: "mcp__decide__headless", input: circularInput() } }), "decide", "onChanged.input must be JSON data"],
    ["a checkbox in statusbar", checkbox({ category: "statusbar" }), "decide", "kind must be statustext in statusbar"],
    ["a checkbox in infobar", checkbox({ category: "infobar" }), "decide", "kind must be infotext in infobar"],
    ["a button whose press input carries a tool key keeps its own text", button({ press: { tool: "mcp__decide__headless", input: { tool: "x" } } }), "decide", "press.input must be a plain object without a tool key"],
  ];

  it.each(rows)("%s", (_name, input, owner, error) => {
    expect(parseSetInput(input, owner)).toEqual({ error });
  });
});
