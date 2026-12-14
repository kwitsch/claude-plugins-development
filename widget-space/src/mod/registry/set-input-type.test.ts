import { describe, expect, it } from "vitest";
import type { WidgetSpaceSetInput } from "../../types/widget-space.d.ts";

describe("WidgetSpaceSetInput", () => {
  it("keeps the fields of each variant, requires them and allows only the kind and place pairs", () => {
    const text: WidgetSpaceSetInput = { id: "a", title: "A", category: "toolbar", kind: "statustext", parts: [{ text: "x" }] };
    const status: WidgetSpaceSetInput = { id: "s", title: "S", category: "statusbar", kind: "statustext", parts: [{ text: "x" }] };
    const button: WidgetSpaceSetInput = { id: "b", title: "B", category: "toolbar", kind: "button", label: "go", press: { tool: "mcp__p__t" } };
    const info: WidgetSpaceSetInput = { id: "i", title: "I", category: "infobar", kind: "infotext", text: "plan" };
    const checkbox: WidgetSpaceSetInput = { id: "c", title: "C", category: "toolbar", kind: "checkbox", label: "go", checked: true, onChanged: { tool: "mcp__p__t", input: { scope: "a" } } };
    // @ts-expect-error a statustext without parts
    const noParts: WidgetSpaceSetInput = { id: "a", title: "A", category: "toolbar", kind: "statustext" };
    // @ts-expect-error a button without label and press
    const noPress: WidgetSpaceSetInput = { id: "b", title: "B", category: "toolbar", kind: "button" };
    // @ts-expect-error a widget without a category
    const noCategory: WidgetSpaceSetInput = { id: "a", title: "A", kind: "statustext", parts: [] };
    // @ts-expect-error an infotext outside infobar
    const infoAbove: WidgetSpaceSetInput = { id: "i", title: "I", category: "toolbar", kind: "infotext", text: "plan" };
    // @ts-expect-error a button outside toolbar
    const buttonInStatus: WidgetSpaceSetInput = { id: "b", title: "B", category: "statusbar", kind: "button", label: "go", press: { tool: "mcp__p__t" } };
    // @ts-expect-error a statustext in infobar
    const textInHint: WidgetSpaceSetInput = { id: "a", title: "A", category: "infobar", kind: "statustext", parts: [] };
    // @ts-expect-error a checkbox without checked
    const noChecked: WidgetSpaceSetInput = { id: "c", title: "C", category: "toolbar", kind: "checkbox", label: "go", onChanged: { tool: "mcp__p__t" } };
    // @ts-expect-error a checkbox without onChanged
    const noOnChanged: WidgetSpaceSetInput = { id: "c", title: "C", category: "toolbar", kind: "checkbox", label: "go", checked: false };
    // @ts-expect-error a checkbox whose checked is no boolean
    const textChecked: WidgetSpaceSetInput = { id: "c", title: "C", category: "toolbar", kind: "checkbox", label: "go", checked: "yes", onChanged: { tool: "mcp__p__t" } };
    // @ts-expect-error a checkbox outside toolbar
    const checkboxInStatus: WidgetSpaceSetInput = { id: "c", title: "C", category: "statusbar", kind: "checkbox", label: "go", checked: true, onChanged: { tool: "mcp__p__t" } };

    expect([text, status, button, info, checkbox, noParts, noPress, noCategory, infoAbove, buttonInStatus, textInHint, noChecked, noOnChanged, textChecked, checkboxInStatus].map((w) => w.kind)).toHaveLength(15);
  });
});
