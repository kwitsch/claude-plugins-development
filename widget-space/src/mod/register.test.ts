import { expect, test } from "claude-code/testing";
import { SET_TOOL_FULL } from "./spec.ts";

test("set_widget is kept out of the model's tool list", async ($) => {
  expect(await $.tool.offer({ tool: SET_TOOL_FULL, provider: { plugin: "widget-space", tier: "user" }, for: "list" })).toEqual({ isOffered: false });
});
