import assert from "node:assert/strict";
import { test } from "vitest";
import { MAX_CONTEXT_CHARS } from "../src/hooks/core/limits.ts";
import { truncate } from "../src/hooks/core/report-text.ts";

const wellFormed = (s: string): boolean => !/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(s);

test("the cap cuts by code point: an emoji straddling it is dropped whole, no lone surrogate reaches the model", () => {
  const head = "x".repeat(MAX_CONTEXT_CHARS - 1);
  const cut = truncate(`${head}😀tail`);

  assert.ok(wellFormed(cut));

  assert.equal(cut, `${head}\n… (truncated)`);

  const whole = truncate(`${head.slice(1)}😀tail`);

  assert.ok(wellFormed(whole));

  assert.equal(whole, `${head.slice(1)}😀\n… (truncated)`);
});
