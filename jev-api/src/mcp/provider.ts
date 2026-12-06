import { contextRefusal, detail } from "../shared/answers.js";
import { escapeRe, hide, hideHost, hostOf, pathForms } from "../shared/url-text.js";
import type { HttpEnv } from "./types.js";

const DEFAULT_JEV_URL = "https://api.typesafe.ai/v1/systemone";
const HTTP_URL = /^https?:\/\/[^/?#\s]+(?:[/?#]\S*)?$/i;
const HTTP_BASE = /^https?:\/\/[^/?#\s]+(?:\/[^?#\s]*)?$/i;
const MAX_DETAIL = 1000;
const MIN_REDACT_KEY = 6;

type Endpoint = { ok: true; url: string } | { ok: false; error: string };

/**
 * Resolves the endpoint for the configured TypeSafe provider.
 *
 * @param jev - The optional full JEV endpoint.
 * @param base - The optional TypeSafe API root.
 * @returns The resolved URL or a configuration error.
 */
export function endpoint(jev: string | undefined, base: string | undefined) {
  if (jev) {
    return (HTTP_URL.test(jev) ? { ok: true, url: jev } : { ok: false, error: "JEV_URL must be an http(s) URL" }) satisfies Endpoint;
  }

  if (base) {
    return (HTTP_BASE.test(base) ? { ok: true, url: base.replace(/\/+$/, "") + "/v1/systemone" } : { ok: false, error: "TYPESAFE_BASE_URL must be an http(s) URL without query or fragment" }) satisfies Endpoint;
  }

  return { ok: true, url: DEFAULT_JEV_URL } satisfies Endpoint;
}

/**
 * Creates a redactor for text returned by the TypeSafe provider or endpoint.
 *
 * @param env - The provider configuration.
 * @param targetUrl - The resolved endpoint.
 * @returns The redaction function and whether numeric response values may contain secrets.
 */
export function apiErrorRedactor(env: HttpEnv, targetUrl: string) {
  const pieces = new Set<string>();

  if (env.jevUrl || env.base) {
    try {
      const u = new URL(targetUrl);
      const segs = u.pathname.split("/");

      if (!env.jevUrl) {
        segs.length = Math.max(0, segs.length - 2);
      }

      const raw = [...segs, ...u.search.slice(1).split("&").flatMap((kv) => kv.split("=")), ...u.searchParams.keys(), ...u.searchParams.values()];

      for (const r of raw) {
        let d = r;

        try {
          d = decodeURIComponent(r);
        } catch {
        }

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
    for (const form of pathForms(env.jevUrl ? targetUrl : targetUrl.slice(0, -"/v1/systemone".length))) {
      literals.set(form, place);
    }

    for (const value of pieces) {
      literals.set(value, place);
    }
  }

  if (env.key && env.key.length >= MIN_REDACT_KEY) {
    literals.set(env.key, "<TYPESAFE_API_KEY>");
  }

  const literalRe = literals.size ? new RegExp([...literals.keys()].sort((x, y) => y.length - x.length).map(escapeRe).join("|"), "g") : undefined;
  const hostLower = hostOf(targetUrl).toLowerCase();
  const hostLits = custom ? [...literals].filter(([literal]) => literal.toLowerCase().includes(hostLower)).sort((x, y) => y[0].length - x[0].length) : [];

  const redact = (text: string) => {
    let output = custom ? hide(text, targetUrl, env.jevUrl ? "<JEV_URL>" : "<TYPESAFE_BASE_URL>/v1/systemone") : text;

    for (const [literal, replacement] of hostLits) {
      output = output.replaceAll(literal, replacement);
    }

    if (custom) {
      output = hideHost(output, targetUrl);
    }

    return literalRe ? output.replace(literalRe, (match) => literals.get(match) ?? match) : output;
  };

  const numericSecrets = (value?: string) => value !== undefined && value.length >= MIN_REDACT_KEY && /^[-+.\deE]+$/.test(value);

  return {
    redact,
    numbers: numericSecrets(env.key) || [...pieces].some(numericSecrets),
  };
}

/**
 * Reads a redacted and bounded reason from a TypeSafe provider error response.
 *
 * @param env - The provider configuration.
 * @param targetUrl - The resolved endpoint.
 * @param body - The raw response body.
 * @returns A redacted reason, if one is present.
 */
export function apiErrorReason(env: HttpEnv, targetUrl: string, body: string) {
  const { redact, numbers } = apiErrorRedactor(env, targetUrl);
  const why = detail(body, redact, numbers);

  if (why === undefined) {
    return undefined;
  }

  if (why.length <= MAX_DETAIL) {
    return why;
  }

  let end = MAX_DETAIL;

  if (/[\uD800-\uDBFF]$/.test(why.slice(0, end))) {
    end--;
  }

  return why.slice(0, end) + "…";
}

/**
 * Reads a context refusal from a raw TypeSafe response body.
 *
 * @param status - The HTTP status code.
 * @param body - The raw response body.
 * @returns The refusal information, if this is a context-size error.
 */
export function apiContextRefusal(status: number, body: string) {
  return status === 400 ? contextRefusal(body) : undefined;
}

/**
 * Redacts an API endpoint, its host, and key from an arbitrary error message.
 *
 * @param env - The provider configuration.
 * @param targetUrl - The resolved endpoint.
 * @param text - The error text.
 * @returns The redacted text.
 */
export function redactApiText(env: HttpEnv, targetUrl: string, text: string) {
  return apiErrorRedactor(env, targetUrl).redact(text);
}
