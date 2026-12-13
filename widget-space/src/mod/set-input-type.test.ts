import { describe, expect, it } from "vitest";
import type { WidgetSpaceSetInput } from "../types/widget-space.d.ts";

describe("WidgetSpaceSetInput", () => {
  it("keeps the fields of each variant, requires them and allows only the kind and place pairs", () => {
    const text: WidgetSpaceSetInput = { id: "a", title: "A", category: "AbovePrompt", kind: "statustext", parts: [{ text: "x" }] };
    const status: WidgetSpaceSetInput = { id: "s", title: "S", category: "Statusbar", kind: "statustext", parts: [{ text: "x" }] };
    const button: WidgetSpaceSetInput = { id: "b", title: "B", category: "AbovePrompt", kind: "button", label: "go", press: { tool: "mcp__p__t" } };
    const info: WidgetSpaceSetInput = { id: "i", title: "I", category: "PromptHint", kind: "infotext", text: "plan" };
    // @ts-expect-error a statustext without parts
    const noParts: WidgetSpaceSetInput = { id: "a", title: "A", category: "AbovePrompt", kind: "statustext" };
    // @ts-expect-error a button without label and press
    const noPress: WidgetSpaceSetInput = { id: "b", title: "B", category: "AbovePrompt", kind: "button" };
    // @ts-expect-error a widget without a category
    const noCategory: WidgetSpaceSetInput = { id: "a", title: "A", kind: "statustext", parts: [] };
    // @ts-expect-error an infotext outside PromptHint
    const infoAbove: WidgetSpaceSetInput = { id: "i", title: "I", category: "AbovePrompt", kind: "infotext", text: "plan" };
    // @ts-expect-error a button outside AbovePrompt
    const buttonInStatus: WidgetSpaceSetInput = { id: "b", title: "B", category: "Statusbar", kind: "button", label: "go", press: { tool: "mcp__p__t" } };
    // @ts-expect-error a statustext in PromptHint
    const textInHint: WidgetSpaceSetInput = { id: "a", title: "A", category: "PromptHint", kind: "statustext", parts: [] };

    expect([text, status, button, info, noParts, noPress, noCategory, infoAbove, buttonInStatus, textInHint].map((w) => w.kind)).toHaveLength(10);
  });
});
