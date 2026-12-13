import { describe, expect, it } from "vitest";
import { SET_SPEC } from "./spec.ts";

describe("SET_SPEC", () => {
  it("pins the description, the places, the kinds and the required fields", () => {
    expect(SET_SPEC.description).toBe("For plugins only: registers or updates one widget of the calling plugin above the prompt, in the status line or in the prompt hint.");
    expect(SET_SPEC.inputSchema.properties.category).toEqual({ type: "string", enum: ["AbovePrompt", "Statusbar", "PromptHint"] });
    expect(SET_SPEC.inputSchema.properties.kind).toEqual({ type: "string", enum: ["statustext", "button", "infotext"] });
    expect(SET_SPEC.inputSchema.properties.text).toEqual({ type: "string" });
    expect(SET_SPEC.inputSchema.required).toEqual(["id", "title", "category", "kind"]);
  });
});
