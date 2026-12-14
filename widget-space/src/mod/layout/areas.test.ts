import { describe, expect, it } from "vitest";
import { SETTINGS_TITLE, TABS_TITLE, WIDGETS_TITLE } from "./areas.js";

describe("area titles", () => {
  it("are pinned literals", () => {
    expect(TABS_TITLE).toBe("Tabs");
    expect(SETTINGS_TITLE).toBe("Settings");
    expect(WIDGETS_TITLE).toBe("Widgets");
  });
});
