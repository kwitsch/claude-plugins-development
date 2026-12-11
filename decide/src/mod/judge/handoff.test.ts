import { describe, expect, it } from "vitest";
import { handoffVerdict, HANDOFF_MARKER } from "./handoff.ts";

const BLOCK = `${HANDOFF_MARKER} Fix this finding against the spec, or keep the spec's implementation? (high a.ts:3 Title)\n- Fix against the spec\n- Keep the spec implementation`;

const open = (excerpt: string) => ({ state: "open_decision", excerpt, source: "marker" });

describe("handoffVerdict", () => {
  it("a marked last block is an open decision with that block as excerpt", () => {
    expect(handoffVerdict(`- F1: detail\n- F2: detail\n\n${BLOCK}`)).toEqual(open(BLOCK));
  });

  it("the options list after a blank line is part of the excerpt", () => {
    expect(handoffVerdict(`${HANDOFF_MARKER} Fix F1?\n\n- a\n- b`)).toEqual(open(`${HANDOFF_MARKER} Fix F1?\n- a\n- b`));
  });

  it.each([`**${HANDOFF_MARKER}** Fix F1?\n- a`, `**Decision needed**: Fix F1?\n- a`, `## ${HANDOFF_MARKER} Fix F1?`, `- ${HANDOFF_MARKER} Fix F1?`])("rendering %j is recognised", (text) => {
    expect(handoffVerdict(`Report.\n\n${text}`)?.state).toBe("open_decision");
  });

  it("a marked block that is not the last one is no hand-off (the work went on)", () => {
    expect(handoffVerdict(`${BLOCK}\n\nAll fixed, the task is complete.`)).toBeUndefined();
    expect(handoffVerdict(`${HANDOFF_MARKER} none, all findings were fixed.\n\nDone.`)).toBeUndefined();
  });

  it("no marker, a wrong case, a marker in a code fence or quote or mid-paragraph: undefined", () => {
    expect(handoffVerdict("All done.\n\n- a\n- b")).toBeUndefined();
    expect(handoffVerdict("decision needed: fix F1?")).toBeUndefined();
    expect(handoffVerdict(`\`\`\`\n${BLOCK}\n\`\`\``)).toBeUndefined();
    expect(handoffVerdict(`> ${BLOCK}`)).toBeUndefined();
    expect(handoffVerdict(`I said ${HANDOFF_MARKER} nothing.`)).toBeUndefined();
  });
});
