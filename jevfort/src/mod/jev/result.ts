import type { ToolResult } from "../engine/data.js";
import { text } from "../context/context.js";
import { isRecord } from "./answers.js";

type ReadResult = { ok: true; text: string } | { ok: false; error: string };

function resultParts(r: ToolResult) {
  if (typeof r.text === "string" && r.text !== "") {
    return r.text;
  }

  if (typeof r.result === "string") {
    return r.result;
  }

  const parts: ReadonlyArray<unknown> = Array.isArray(r.result) ? r.result : [];

  return parts.map((p) => (isRecord(p) && p["type"] === "text" && typeof p["text"] === "string" ? p["text"] : "")).join("");
}

/**
 * Reads the real MCP result of the request tool: a `deny`, `isError` or an empty text is an error.
 *
 * @param r - What `$.tool.call` answered.
 * @returns The text, or the error.
 */
export function resultText(r: ToolResult) {
  if (r.deny !== undefined) {
    return { ok: false, error: text(r.deny) } satisfies ReadResult;
  }

  const read = resultParts(r);

  if (r.isError === true) {
    return { ok: false, error: read === "" ? "request: no result" : read } satisfies ReadResult;
  }

  return read === "" ? ({ ok: false, error: "request: no result" } satisfies ReadResult) : ({ ok: true, text: read } satisfies ReadResult);
}
