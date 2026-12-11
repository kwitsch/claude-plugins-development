import { expect, test } from "vitest";
import type { Io } from "../engine/io.ts";
import { summarizeResult } from "./summarize.ts";

test("summarizeResult preserves a rejected model completion's reason", async () => {
  const io: Pick<Io, "complete"> = {
    complete: async () => {
      throw new Error("provider unavailable");
    },
  };

  expect(await summarizeResult(io, "request", "action", "output")).toEqual({ ok: false, reason: "provider unavailable" });
});
