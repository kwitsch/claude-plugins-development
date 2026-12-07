import type { JsonValue as Json, ToolCallResult as ToolResult } from "claude-code";
import { SIZES } from "./question.js";
import type { Size } from "./question.js";

/** A System One choice answer read for the size. */
export type Pick = {
  /** The option chosen. */
  size: Size;
  /** `probabilities[choice]`. */
  probability: number;
};

/**
 * Reads the text `mcp__plugin_jev-api_jev__request` returns for one `choice` question.
 *
 * @param text - The result text: a JSON array of answers.
 * @returns The choice and its probability, or undefined when the text is not a valid choice answer.
 */
export function readAnswer(text: string) {
  let list: unknown;

  try {
    list = JSON.parse(text);
  } catch {
    return undefined;
  }

  const a: unknown = Array.isArray(list) ? list[0] : undefined;

  if (!isRecord(a)) {
    return undefined;
  }

  const { type, choice, probabilities } = a;

  if (type !== "choice" || typeof choice !== "string" || !isSize(choice) || !isRecord(probabilities)) {
    return undefined;
  }

  const p = probabilities[choice];

  return typeof p === "number" && Number.isFinite(p) ? { size: choice, probability: p } : undefined;
}

const isRecord = (value: unknown): value is Record<string, Json> => typeof value === "object" && value !== null;

function isSize(s: string): s is Size {
  return (SIZES as ReadonlyArray<string>).includes(s);
}

/**
 * Reads a plain model answer.
 *
 * @param text - The model's reply.
 * @returns The size at its start, or undefined.
 */
export function readModelSize(text: string) {
  const m = /^(XL|S|M|L)\b/.exec(text.trim());

  return m && isSize(m[1]) ? m[1] : undefined;
}

/**
 * The text of a `$.tool.call` result (a hook-served tool answers a string `result`, a real MCP tool text parts).
 *
 * @param r - The result.
 * @returns The text, or undefined for a refusal, an error or a result without text.
 */
export function textOf(r: ToolResult) {
  if (r.deny !== undefined || r.isError === true) {
    return undefined;
  }

  if (typeof r.text === "string" && r.text !== "") {
    return r.text;
  }

  if (typeof r.result === "string") {
    return r.result || undefined;
  }

  if (!Array.isArray(r.result)) {
    return undefined;
  }

  const parts = r.result.map((p: unknown) => (typeof p === "object" && p !== null && "text" in p && typeof p.text === "string" ? p.text : "")).filter((t) => t !== "");

  return parts.length ? parts.join("\n") : undefined;
}
