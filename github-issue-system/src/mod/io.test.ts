import { describe, expect, it } from "vitest";
import { freshMemory, resetMemory, restartMemory } from "./io.ts";

describe("resetMemory", () => {
  it("clears the run state and bumps the generation, so awaiting work can tell it is stale", () => {
    const mem = freshMemory();

    mem.viewer = "me";
    mem.askedOn = 5;
    mem.cwd = "/x";

    mem.headSeen.set("h", 1);

    mem.sessionGone.set("s", 1);

    mem.reviewBackoff.set("k", 1);

    mem.tools.gh = "ok";

    resetMemory(mem);

    expect(mem).toMatchObject({ viewer: "", cwd: undefined, gen: 1 });
    expect(mem.askedOn).toBe(Number.NEGATIVE_INFINITY);
    expect(mem.headSeen.size + mem.sessionGone.size + mem.reviewBackoff.size).toBe(0);
    expect(mem.tools.gh).toBe("unknown");
  });

  it("keeps the interactive flag: /clear raises session.end and no session.start follows", () => {
    const mem = freshMemory();

    mem.interactive = true;

    resetMemory(mem);

    expect(mem.interactive).toBe(true);
  });

  it("a fresh memory is not interactive and never asked", () => {
    expect(freshMemory()).toMatchObject({ interactive: false, askedOn: Number.NEGATIVE_INFINITY });
  });
});

describe("restartMemory", () => {
  it("forgets first sights, review pauses and tool probes so a later on starts its clocks anew; the rest stays", () => {
    const mem = freshMemory();

    mem.headSeen.set("h", 1);

    mem.sessionGone.set("s", 1);

    mem.reviewBackoff.set("k", 1);

    mem.tools.gh = "ok";
    mem.tools.copilot = "limited";

    mem.cleanupTries.set("x", 1);

    mem.interactive = true;

    restartMemory(mem);

    expect(mem.headSeen.size + mem.sessionGone.size + mem.reviewBackoff.size).toBe(0);
    expect(mem.tools).toEqual({ gh: "unknown", ghDetail: "", copilot: "unknown", copilotUntil: 0 });
    expect(mem.cleanupTries.get("x")).toBe(1);
    expect(mem.interactive).toBe(true);
  });
});
