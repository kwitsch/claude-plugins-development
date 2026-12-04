// claude-tests/world.ts copies four constants of src/ as literals (`claude plugin test` cannot import src/); this keeps
// the copies in sync. Vitest only.
import { expect, it } from "vitest";
import { COMPACTION_PREFIX as WORLD_COMPACTION_PREFIX, FALLBACK_MODEL as WORLD_FALLBACK_MODEL, MAX_READ_BYTES as WORLD_MAX_READ_BYTES, SIZES as WORLD_SIZES } from "../claude-tests/world.ts";
import { MAX_READ_BYTES } from "../src/hooks/check-file.ts";
import { COMPACTION_PREFIX } from "../src/hooks/environment.ts";
import { FALLBACK_MODEL, SIZES } from "../src/hooks/size.ts";

it("the constants copied into claude-tests/world.ts equal the ones in src/hooks", () => {
  expect(WORLD_FALLBACK_MODEL).toBe(FALLBACK_MODEL);
  expect(WORLD_MAX_READ_BYTES).toBe(MAX_READ_BYTES);
  expect(WORLD_COMPACTION_PREFIX).toBe(COMPACTION_PREFIX);
  expect(WORLD_SIZES).toEqual([...SIZES]);
});
