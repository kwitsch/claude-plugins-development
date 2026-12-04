// MAX_CONTEXT_CHARS output capping and MAX_BUFFER_BYTES output collection; ported from test/universal-lint/truncation.bats.
import assert from "node:assert/strict";
import { test } from "vitest";
import { MAX_CONTEXT_CHARS, truncate } from "../src/hooks/lint-core.ts";

/** Whether a string has no lone surrogate (`isWellFormed` needs a newer lib than the tests compile with). */
const wellFormed = (s: string): boolean => !/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(s);

test("the cap cuts by code point: an emoji straddling it is dropped whole, no lone surrogate reaches the model", () => {
  const head = "x".repeat(MAX_CONTEXT_CHARS - 1);
  const cut = truncate(`${head}😀tail`); // the emoji's high surrogate is the MAX_CONTEXT_CHARS-th code unit

  assert.ok(wellFormed(cut));

  assert.equal(cut, `${head}\n… (truncated)`);

  const whole = truncate(`${head.slice(1)}😀tail`); // the emoji ends exactly at the cap: it stays

  assert.ok(wellFormed(whole));

  assert.equal(whole, `${head.slice(1)}😀\n… (truncated)`);
});
