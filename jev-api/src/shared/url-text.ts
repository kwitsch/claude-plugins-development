import { parsedUrl } from "./url-parse.js";

/**
 * Replaces a URL in an error text, as the URL parser spells it and as given, with a placeholder.
 *
 * @param text - The error text.
 * @param url - The URL to hide.
 * @param placeholder - What stands in its place.
 * @returns The text without the URL.
 */
export function hide(text: string, url: string, placeholder: string) {
  const href = parsedUrl(url)?.href ?? url;

  const enc = [...new Set([href, url])].map((u) => escapeRe(encodeURIComponent(u))).join("|");

  return text.replaceAll(href, placeholder).replaceAll(url, placeholder).replaceAll(new RegExp(enc, "gi"), placeholder);
}

export function escapeRe(text: string) {
  return text.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
}

export function pathForms(url: string) {
  const forms = [url.replace(/^[a-z][a-z\d+.-]*:\/\/[^/?#]*/i, "")];
  const u = parsedUrl(url);

  if (u) {
    forms.push(u.pathname + u.search, u.search);
  }

  return [...new Set(forms)].filter((f) => f.length > 1);
}

export function hostOf(url: string) {
  try {
    return new URL(url).hostname || "\0";
  } catch {
    return "\0";
  }
}

/**
 * Replaces the bare host of a URL in an error text. A DNS failure quotes only the host (`getaddrinfo ENOTFOUND <host>`,
 * live on 2.1.325), which may be private too. Only whole host names are replaced, ignoring case: the host `jev` must
 * not turn `jev-latest` or `api.jev`, nor the host `10.0.0.5` turn `110.0.0.5`, into something else. A host right after a percent escape (`http%3A%2F%2Fhost`) counts as whole.
 *
 * @param text - The text.
 * @param url - The endpoint URL; one that does not parse changes nothing.
 * @returns The text with the host as `<host>`.
 */
export function hideHost(text: string, url: string) {
  let host: string;

  try {
    host = new URL(url).hostname;
  } catch {
    return text;
  }

  if (!host) {
    return text;
  }

  let t = text;

  for (const h of new Set([host, host.replace(/^\[(.*)\]$/, "$1")])) {
    t = t.replaceAll(new RegExp(`(?:(?<![\\w.-])|(?<=%[0-9a-f]{2}))${escapeRe(h)}(?![\\w-])`, "gi"), "<host>");
  }

  return t;
}
