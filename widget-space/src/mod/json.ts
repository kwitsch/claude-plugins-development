/** JSON data (structurally the contract's `WidgetSpaceJson`). */
export type Json = string | number | boolean | null | Array<Json> | { [key: string]: Json };

/** A JSON object: how every input object is read before its fields are checked. */
export type JsonObject = { [key: string]: Json };

/**
 * Whether a value is an object that is no array and not null.
 *
 * @param v - The value.
 * @returns True for a non-null, non-array object.
 */
export const isObject = (v: unknown): v is JsonObject => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Whether a value is a plain object: an object literal or one without a prototype.
 *
 * @param v - The value.
 * @returns True for a plain object.
 */
export const isPlainObject = (v: unknown): v is JsonObject => isObject(v) && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
