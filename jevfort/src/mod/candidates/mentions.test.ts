import { expect, test } from "vitest";
import { mentionedPaths } from "./mentions.ts";

test("mentionedPaths scans a 400 KB text full of quotes and paths in bounded time", async () => {
  expect(mentionedPaths(["\"abc\" a/b.ts ".repeat(30_000)])).toEqual(["a/b.ts"]);
});

