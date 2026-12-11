import { describe, expect, it } from "vitest";
import { handoffVerdict, HANDOFF_MARKER } from "./handoff.ts";

const BLOCK = `${HANDOFF_MARKER} Fix this finding against the spec, or keep the spec's implementation? (high a.ts:3 Title)\n- Fix against the spec\n- Keep the spec implementation`;

describe("handoffVerdict", () => {
  it("a marked last block is an open decision with that block as excerpt", () => {
    expect(handoffVerdict(`- F1: detail\n- F2: detail\n\n${BLOCK}`)).toEqual({ state: "open_decision", excerpt: BLOCK, source: "jev" });
  });

  it("bold marker and the last of several marked blocks", () => {
    const second = `**${BLOCK}`.replace("Fix this finding", "**Fix that finding");

    expect(handoffVerdict(`${BLOCK}\n\n${second}`)?.excerpt).toBe(second);
  });

  it("no marker, or one inside a code fence or quote: undefined", () => {
    expect(handoffVerdict("All done.\n\n- a\n- b")).toBeUndefined();
    expect(handoffVerdict(`\`\`\`\n${BLOCK}\n\`\`\``)).toBeUndefined();
    expect(handoffVerdict(`> ${BLOCK}`)).toBeUndefined();
  });

  it("the marker mid-paragraph is no hand-off", () => {
    expect(handoffVerdict(`I said ${HANDOFF_MARKER} nothing.`)).toBeUndefined();
  });
});
