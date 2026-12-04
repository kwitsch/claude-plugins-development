import { isRecord, json } from "./basics.js";

const CONTEXT_ERROR = "exceed_context_size_error";

/**
 * Extracts the API's reason from an error body: its `detail`, else the `message` of its `error` object.
 *
 * @param text - The raw response body.
 * @param redact - Replaces what must not reach the model; applied to every string and object key of the reason before a non-string one is made into JSON text.
 * @param numbers - Whether a number can carry a secret (the key is made of number characters): only then is every number of the body redacted, which costs seconds on an error body of megabytes of numbers.
 * @returns The reason redacted (a string as is, anything else JSON-stringified), or undefined when there is none.
 */
export function detail(text: string, redact: (s: string) => string, numbers: boolean) {
  const body = json(text, numbers ? (_k, v, c) => (typeof v === "number" && c?.source !== undefined && redact(c.source) !== c.source ? c.source : v) : undefined);

  if (!isRecord(body)) {
    return undefined;
  }

  const error = body["error"];
  const why = body["detail"] ?? (isRecord(error) ? error["message"] : undefined);

  if (why === undefined) {
    return undefined;
  }

  const clean = (v: unknown) => {
    if (typeof v === "string") {
      return redact(v);
    }

    if (typeof v === "number") {
      return numbers && redact(String(v)) !== String(v) ? redact(String(v)) : v;
    }

    return isRecord(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [redact(k), x])) : v;
  };

  return typeof why === "string" ? redact(why) : JSON.stringify(why, (_k, v: unknown) => clean(v));
}

/**
 * Reads System One's refusal of a prompt over its context window: HTTP 400, `error.type` `exceed_context_size_error`,
 * with the exact token count of the prompt and the context size as whole numbers.
 *
 * @param text - The raw response body.
 * @returns The refused prompt's tokens and the server's context window, or undefined for any other body.
 */
export function contextRefusal(text: string) {
  const body = json(text);
  const error = isRecord(body) ? body["error"] : undefined;

  if (!isRecord(error) || error["type"] !== CONTEXT_ERROR) {
    return undefined;
  }

  const tokens = error["n_prompt_tokens"];
  const nctx = error["n_ctx"];

  if (typeof tokens !== "number" || typeof nctx !== "number" || !Number.isInteger(tokens) || !Number.isInteger(nctx) || nctx < 2 || tokens < nctx) {
    return undefined;
  }

  return { tokens, nctx };
}
