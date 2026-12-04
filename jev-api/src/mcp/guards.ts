import type { Json } from "../shared/basics.js";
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

/**
 * Whether a value is a plain object (not an array, not null).
 *
 * @param v - The value to test.
 * @returns True for a plain object.
 */
export function isRecord(v: unknown): v is Record<string, Json> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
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
