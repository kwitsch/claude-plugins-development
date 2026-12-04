import { expect, it } from "vitest";
import { COMPACTION_PREFIX as WORLD_COMPACTION_PREFIX, FALLBACK_MODEL as WORLD_FALLBACK_MODEL, MAX_READ_BYTES as WORLD_MAX_READ_BYTES, SIZES as WORLD_SIZES } from "../claude-tests/copies.ts";
import { MAX_READ_BYTES } from "../src/hooks/check-file.ts";
import { COMPACTION_PREFIX } from "../src/hooks/compaction.ts";
import { FALLBACK_MODEL } from "../src/hooks/size/model.ts";
import { SIZES } from "../src/hooks/size/question.ts";

it("the constants copied into claude-tests/copies.ts equal the ones in src/hooks", () => {
  expect(WORLD_FALLBACK_MODEL).toBe(FALLBACK_MODEL);
  expect(WORLD_MAX_READ_BYTES).toBe(MAX_READ_BYTES);
  expect(WORLD_COMPACTION_PREFIX).toBe(COMPACTION_PREFIX);
  expect(WORLD_SIZES).toEqual([...SIZES]);
});
