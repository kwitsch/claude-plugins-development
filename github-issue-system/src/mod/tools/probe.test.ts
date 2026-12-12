import { describe, expect, it } from "vitest";
import { fakeWorld } from "../../../test/support/fake-io.ts";
import { probeCopilot, probeGh } from "./probe.ts";

describe("probeCopilot", () => {
  it("copilot --version exit 0: ok, asked once per activation", async () => {
    const f = fakeWorld();

    await probeCopilot(f.io, f.mem);

    await probeCopilot(f.io, f.mem);

    expect(f.mem.tools.copilot).toBe("ok");
    expect(f.runs.filter((r) => r.argv[0] === "copilot").length).toBe(1);
  });

  it("a failing copilot --version: missing", async () => {
    const f = fakeWorld({ fails: (a) => a[0] === "copilot" });

    await probeCopilot(f.io, f.mem);

    expect(f.mem.tools.copilot).toBe("missing");
  });
});

describe("probeGh", () => {
  it("gh auth status exit 0: ok, no detail", async () => {
    const f = fakeWorld();

    expect(await probeGh(f.io, f.mem)).toBe(true);

    expect(f.mem.tools).toMatchObject({ gh: "ok", ghDetail: "" });
  });

  it("a failing gh auth status: down, with the first stderr line cut to 80", async () => {
    const f = fakeWorld({ fails: (a) => a[0] === "gh" });

    expect(await probeGh(f.io, f.mem)).toBe(false);

    expect(f.mem.tools).toMatchObject({ gh: "down", ghDetail: "gh auth status: boom" });
  });

  it("recovers: the next probe that passes clears the detail", async () => {
    const f = fakeWorld({ fails: (a) => a[0] === "gh" });

    await probeGh(f.io, f.mem);

    f.w.fails = () => false;

    await probeGh(f.io, f.mem);

    expect(f.mem.tools).toMatchObject({ gh: "ok", ghDetail: "" });
  });
});
