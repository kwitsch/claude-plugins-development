import { describe, expect, it } from "vitest";
import type { WidgetSpaceSetInput } from "../types/widget-space.d.ts";

describe("WidgetSpaceSetInput", () => {
  it("keeps the fields of both variants and requires them", () => {
    const text: WidgetSpaceSetInput = { id: "a", title: "A", kind: "statustext", parts: [{ text: "x" }] };
    const button: WidgetSpaceSetInput = { id: "b", title: "B", kind: "button", label: "go", press: { tool: "mcp__p__t" } };
    // @ts-expect-error a statustext without parts
    const noParts: WidgetSpaceSetInput = { id: "a", title: "A", kind: "statustext" };
    // @ts-expect-error a button without label and press
    const noPress: WidgetSpaceSetInput = { id: "b", title: "B", kind: "button" };

    expect([text.kind, button.kind, noParts.kind, noPress.kind]).toHaveLength(4);
  });
});
