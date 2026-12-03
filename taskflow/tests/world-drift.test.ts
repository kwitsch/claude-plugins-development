// claude-tests/world.ts copies four constants of src/ as literals (`claude plugin test` cannot import src/); this keeps
// the copies in sync. Vitest only.
import { expect, it } from "vitest";
import * as world from "../claude-tests/world.ts";
import { MAX_READ_BYTES } from "../src/hooks/check-file.ts";
import { COMPACTION_PREFIX } from "../src/hooks/environment.ts";
import { FALLBACK_MODEL, SIZES } from "../src/hooks/size.ts";

it("the constants copied into claude-tests/world.ts equal the ones in src/hooks", () => {
  expect(world.FALLBACK_MODEL).toBe(FALLBACK_MODEL);
  expect(world.MAX_READ_BYTES).toBe(MAX_READ_BYTES);
  expect(world.COMPACTION_PREFIX).toBe(COMPACTION_PREFIX);
  expect(world.SIZES).toEqual([...SIZES]);
});
