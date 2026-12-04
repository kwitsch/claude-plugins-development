/** The tool result of a `request` call: its answers, or the error it was denied with. */
export type Result = { result?: string; deny?: string };

/**
 * Narrows an untyped engine value to a plain object.
 *
 * @param v - The value.
 * @returns The object; throws for anything else.
 */
// oxlint-disable-next-line quality/no-unsafe-dictionary-type -- narrows an untyped engine value of any shape
export const asRecord = (v: unknown): Record<string, unknown> => {
  if (typeof v === "object" && v !== null && !Array.isArray(v)) {
    return Object.fromEntries(Object.entries(v));
  }

  throw new Error("not a plain object");
};

/**
 * Reads the answer or the denial of a tool call.
 *
 * @param v - What `$.tool.call` resolved with.
 * @returns The {@link Result}.
 */
export const toResult = (v: unknown): Result => {
  const o = asRecord(v);
  const out: Result = {};

  if (typeof o["result"] === "string") {
    out.result = o["result"];
  }

  if (typeof o["deny"] === "string") {
    out.deny = o["deny"];
  }

  return out;
};

/**
 * Reads the `init` of an `http.fetch` event.
 *
 * @param v - The event's `init`.
 * @returns Its method, headers and body.
 */
export const initOf = (v: unknown) => {
  const o = asRecord(v);

  return { method: String(o["method"]), headers: Object.fromEntries(Object.entries(asRecord(o["headers"] ?? {})).map(([name, value]) => [name, String(value)])), body: String(o["body"]) };
};

/**
 * Reads a stored density sample.
 *
 * @param v - The stored value.
 * @returns Its `v` and `n`.
 */
export const learned = (v: unknown) => {
  const o = asRecord(v);

  return { v: Number(o["v"]), n: Number(o["n"]) };
};
