/**
 * Parses a URL without keeping the parser's error, which may quote the URL.
 *
 * @param url - The URL text.
 * @returns The parsed URL, or undefined for text that is no URL.
 */
export function parsedUrl(url: string) {
  return URL.canParse(url) ? new URL(url) : undefined;
}

/**
 * Percent-decodes a text.
 *
 * @param text - The text.
 * @returns The decoded text, or the text itself when it is no valid percent encoding.
 */
export function decodedOrSame(text: string) {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}
