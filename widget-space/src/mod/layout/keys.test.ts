import { describe, expect, it } from "vitest";
import { BORDER_KEY } from "./border.js";
import { menuKey, moveKey, readKey, rowKey, SEPARATOR_KEY, tabKey } from "./keys.js";

describe("keys", () => {
  it("are pinned literals", () => {
    expect(rowKey("decide/headless")).toBe("w:decide/headless");
    expect(menuKey("decide/headless")).toBe("m:decide/headless");
    expect(moveKey("decide/headless", -1)).toBe("u:decide/headless");
    expect(moveKey("decide/headless", 1)).toBe("d:decide/headless");
    expect(tabKey("statusbar")).toBe("t:statusbar");
    expect(SEPARATOR_KEY).toBe("s:separator");
    expect(BORDER_KEY).toBe("s:border");
  });
});

describe("readKey", () => {
  const rows: Array<[string, ReturnType<typeof readKey>]> = [
    ["w:decide/headless", { kind: "row", ref: "decide/headless" }],
    ["m:decide/headless", { kind: "menu", ref: "decide/headless" }],
    ["m:close", undefined],
    ["u:decide/headless", { kind: "move", ref: "decide/headless", by: -1 }],
    ["d:decide/headless", { kind: "move", ref: "decide/headless", by: 1 }],
    ["t:toolbar", { kind: "tab", category: "toolbar" }],
    ["t:statusbar", { kind: "tab", category: "statusbar" }],
    ["t:infobar", { kind: "tab", category: "infobar" }],
    ["t:AbovePrompt", undefined],
    ["t:Footer", undefined],
    ["c:toolbar", { kind: "enable", category: "toolbar" }],
    ["c:infobar", { kind: "enable", category: "infobar" }],
    ["c:AbovePrompt", undefined],
    ["c:decide/headless", undefined],
    ["s:separator", { kind: "separator" }],
    ["s:border", { kind: "border" }],
    ["s:other", undefined],
    ["s:", undefined],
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
