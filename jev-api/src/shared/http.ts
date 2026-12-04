import { contextRefusal, detail } from "./answers.js";
import { messageOf } from "./basics.js";
import type { Json } from "./basics.js";
import { escapeRe, hide, hideHost, hostOf, pathForms } from "./url-text.js";

const DEFAULT_JEV_URL = "https://api.typesafe.ai/v1/systemone";

const DEFAULT_MODEL = "jev-latest";

const HTTP_URL = /^https?:\/\/[^/?#\s]+(?:[/?#]\S*)?$/i;

const HTTP_BASE = /^https?:\/\/[^/?#\s]+(?:\/[^?#\s]*)?$/i;

const MAX_DETAIL = 1000;

const MIN_REDACT_KEY = 6;

/** The env values of a request, trimmed; undefined when unset or blank. */
export type HttpEnv = {
  /** TYPESAFE_API_KEY. */
  key?: string | undefined;
  /** TYPESAFE_BASE_URL. */
  base?: string | undefined;
  /** JEV_URL. */
  jevUrl?: string | undefined;
  /** TYPESAFE_DEFAULT_MODEL. */
  model?: string | undefined;
};

/** What one System One request came to. */
export type Outcome =
  | {
    /** A 2xx answer. */
    kind: "ok";
    /** The HTTP status. */
    status: number;
    /** The response body, unchanged. */
    text: string;
  }
  | {
    /** Any other status. */
    kind: "http";
    /** The HTTP status. */
    status: number;
    /** The API's reason (its `detail` or `error.message`), redacted and cut after {@link MAX_DETAIL} characters. */
    reason?: string;
    /** For a 400 `exceed_context_size_error`: the exact tokens of the refused prompt and the server's context window. */
    refusal?: { tokens: number; nctx: number };
  }
  | {
    /** No answer: the request failed before there was one. */
    kind: "error";
    /** `timeout` and `aborted` come from the caller's `doFetch`; `config` is an invalid endpoint variable; `unconfigured` is a server that has not been given its configuration yet; `network` is anything else. */
    code: "timeout" | "aborted" | "network" | "config" | "unconfigured";
    /** The redacted text for the model. */
    message: string;
  };

interface RequestHeaders {
  [name: string]: string;
}

/** The HTTP call of the caller: resolves status and body text, throws on failure (an `Error` named `TimeoutError` or `AbortError` for the two ends the caller sets). */
export type DoFetch = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ status: number; text: string }>;

/**
 * Resolves the System One endpoint: JEV_URL, else TYPESAFE_BASE_URL plus `/v1/systemone`, else the default.
 *
 * @param jev - The trimmed JEV_URL value (full route), undefined when unset or blank.
 * @param base - The trimmed TYPESAFE_BASE_URL value (API root), undefined when unset or blank.
 * @returns The URL, or the error naming the invalid variable (an invalid set value never falls back).
 */
// oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
export function endpoint(jev: string | undefined, base: string | undefined): { ok: true; url: string } | { ok: false; error: string } {
  if (jev) {
    return HTTP_URL.test(jev) ? { ok: true, url: jev } : { ok: false, error: "JEV_URL must be an http(s) URL" };
  }

  if (base) {
    return HTTP_BASE.test(base) ? { ok: true, url: base.replace(/\/+$/, "") + "/v1/systemone" } : { ok: false, error: "TYPESAFE_BASE_URL must be an http(s) URL without query or fragment" };
  }

  return { ok: true, url: DEFAULT_JEV_URL };
}

/**
 * Sends the questions of one call in one System One request and says what came of it.
 *
 * @param env - The env values, trimmed.
 * @param state - The text the questions are about.
 * @param questionsObject - The `questions` of the request body, keyed as the answers come back.
 * @param doFetch - The caller's HTTP call; it sets timeout and cancellation and throws a `TimeoutError` or `AbortError` for those.
 * @returns The outcome; never rejects. Every text in it that may carry the endpoint or the key is redacted.
 */
// oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
export async function sendRequest(env: HttpEnv, state: string, questionsObject: Record<string, Json>, doFetch: DoFetch): Promise<Outcome> {
  const target = endpoint(env.jevUrl, env.base);

  if (!target.ok) {
    return { kind: "error", code: "config", message: target.error };
  }

  const { key } = env;
  const headers: RequestHeaders = { "Content-Type": "application/json" };

  if (key && /^https:/i.test(target.url)) {
    headers["Authorization"] = `Bearer ${key}`;
  }

  const pieces = new Set<string>();

  if (env.jevUrl || env.base) {
    try {
      const u = new URL(target.url);
      const segs = u.pathname.split("/");

      if (!env.jevUrl) {
        segs.length = Math.max(0, segs.length - 2);
      }

      const raw = [...segs, ...u.search.slice(1).split("&").flatMap((kv) => kv.split("=")), ...u.searchParams.keys(), ...u.searchParams.values()];

      for (const r of raw) {
        let d = r;

        try {
          d = decodeURIComponent(r);
        } catch {}

        for (const v of [r, d]) {
          if (v.length >= MIN_REDACT_KEY) {
            pieces.add(v);
          }
        }
      }
    } catch {
    }
  }

  const custom = env.jevUrl || env.base;
  const place = env.jevUrl ? "<JEV_URL>" : "<TYPESAFE_BASE_URL>";
  const literals = new Map<string, string>();

  if (custom) {
    for (const f of pathForms(env.jevUrl ? target.url : target.url.slice(0, -"/v1/systemone".length))) {
      literals.set(f, place);
    }

    for (const v of pieces) {
      literals.set(v, place);
    }
  }

  if (key && key.length >= MIN_REDACT_KEY) {
    literals.set(key, "<TYPESAFE_API_KEY>");
  }

  const literalRe = literals.size ? new RegExp([...literals.keys()].sort((x, y) => y.length - x.length).map(escapeRe).join("|"), "g") : undefined;
  const hostLower = hostOf(target.url).toLowerCase();
  const hostLits = custom ? [...literals].filter(([l]) => l.toLowerCase().includes(hostLower)).sort((x, y) => y[0].length - x[0].length) : [];

  const redact = (text: string) => {
    let t = custom ? hide(text, target.url, env.jevUrl ? "<JEV_URL>" : "<TYPESAFE_BASE_URL>/v1/systemone") : text;

    for (const [l, p] of hostLits) {
      t = t.replaceAll(l, p);
    }

    if (custom) {
      t = hideHost(t, target.url);
    }

    return literalRe ? t.replace(literalRe, (m) => literals.get(m) ?? m) : t;
  };

  try {
    const res = await doFetch(target.url, { method: "POST", headers, body: JSON.stringify({ model: env.model ?? DEFAULT_MODEL, state, questions: questionsObject }) });

    if (res.status >= 200 && res.status < 300) {
      return { kind: "ok", status: res.status, text: res.text };
    }

    const refusal = res.status === 400 ? contextRefusal(res.text) : undefined;
    const numeric = (s?: string) => s !== undefined && s.length >= MIN_REDACT_KEY && /^[-+.\deE]+$/.test(s);
    const why = detail(res.text, redact, numeric(key) || [...pieces].some(numeric));
    let reason = why === undefined ? "" : why.trim();

    if (reason.length > MAX_DETAIL) {
      reason = reason.slice(0, MAX_DETAIL);

      if (/[\uD800-\uDBFF]$/.test(reason)) {
        reason = reason.slice(0, -1);
      }

      reason += "…";
    }

    const outcome: Extract<Outcome, { kind: "http" }> = { kind: "http", status: res.status };

    if (reason !== "") {
      outcome.reason = reason;
    }

    if (refusal) {
      outcome.refusal = refusal;
    }

    return outcome;
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    const code = name === "TimeoutError" ? "timeout" : name === "AbortError" ? "aborted" : "network";

    return { kind: "error", code, message: redact(messageOf(error)) };
  }
}
