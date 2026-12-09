import { OVERFLOWS } from "./options.js";
import type { Overflow } from "./options.js";
import { TYPES } from "./types.js";
import type { QuestionType } from "./types.js";

/**
 * Whether a value is one of the overflow modes.
 *
 * @param v - The value to test.
 * @returns True for `error`, `truncate` or `haiku`.
 */
export function isOverflow(v: unknown): v is Overflow {
  return (OVERFLOWS as ReadonlyArray<unknown>).includes(v);
}

export { isRecord } from "../shared/basics.js";

/**
 * Whether a value is a finite number from 0 to 1.
 *
 * @param v - The value to test.
 * @returns True for a probability.
 */
export function isUnit(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1;
}

/**
 * Whether a value is a string or undefined.
 *
 * @param v - The value to test.
 * @returns True for a string or undefined.
 */
export function isOptionalString(v: unknown): v is string | undefined {
  return v === undefined || typeof v === "string";
}

/**
 * Whether a value is a string with content after trimming.
 *
 * @param v - The value to test.
 * @returns True for a non-blank string.
 */
export function isText(v: unknown): v is string {
  return typeof v === "string" && v.trim() !== "";
}

/**
 * Whether a value is one of the question types.
 *
 * @param v - The value to test.
 * @returns True for `noul`, `choice` or `score`.
 */
export function isType(v: unknown): v is QuestionType {
  return (TYPES as ReadonlyArray<unknown>).includes(v);
}
