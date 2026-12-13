import { describe, expect, it } from "vitest";
import { CLOSE_KEY, menuKey, moveKey, readKey, rowKey, tabKey } from "./keys.ts";

describe("keys", () => {
  it("are pinned literals", () => {
    expect(rowKey("decide/headless")).toBe("w:decide/headless");
    expect(menuKey("decide/headless")).toBe("m:decide/headless");
    expect(moveKey("decide/headless", -1)).toBe("u:decide/headless");
    expect(moveKey("decide/headless", 1)).toBe("d:decide/headless");
    expect(tabKey("Statusbar")).toBe("t:Statusbar");
    expect(CLOSE_KEY).toBe("m:close");
  });
});

describe("readKey", () => {
  const rows: Array<[string, ReturnType<typeof readKey>]> = [
    ["w:decide/headless", { kind: "row", ref: "decide/headless" }],
    ["m:decide/headless", { kind: "menu", ref: "decide/headless" }],
    ["m:close", { kind: "close" }],
    ["u:decide/headless", { kind: "move", ref: "decide/headless", by: -1 }],
    ["d:decide/headless", { kind: "move", ref: "decide/headless", by: 1 }],
    ["t:AbovePrompt", { kind: "tab", category: "AbovePrompt" }],
    ["t:Statusbar", { kind: "tab", category: "Statusbar" }],
    ["t:PromptHint", { kind: "tab", category: "PromptHint" }],
    ["t:Footer", undefined],
    ["t:decide/headless", undefined],
    ["w:noslash", undefined],
    ["m:noslash", undefined],
    ["u:noslash", undefined],
    ["d:noslash", undefined],
    ["x:decide/headless", undefined],
    ["headless", undefined],
  ];

  it.each(rows)("readKey(%j)", (element, want) => {
    expect(readKey(element)).toEqual(want);
  });
});
