export function stripJsonComments(text: string) {
  let out = "";
  let i = 0;
  let inString = false;

  while (i < text.length) {
    const c = text[i];

    if (inString) {
      if (c === "\\") {
        out += c + (text[i + 1] ?? "");

        i += 2;

        continue;
      }

      if (c === "\"") {
        inString = false;
      }

      out += c;

      i++;

      continue;
    }

    if (c === "\"") {
      inString = true;

      out += c;

      i++;

      continue;
    }

    if (c === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") {
        i++;
      }

      continue;
    }

    if (c === "/" && text[i + 1] === "*") {
      i += 2;

      while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) {
        i++;
      }

      i += 2;

      out += " ";

      continue;
    }

    out += c;

    i++;
  }

  return out;
}

/**
 * Drop JSONC trailing commas (a `,` followed only by whitespace before `}`/`]`),
 * string-aware so a value like `"a,}"` is left intact. Run after stripJsonComments.
 *
 * @param text - Comment-free JSONC text.
 * @returns The text without trailing commas.
 */
export function stripTrailingCommas(text: string) {
  let out = "";
  let inString = false;

  for (let i = 0; i < text.length; i++) {
    const c = text[i];

    if (inString) {
      if (c === "\\") {
        out += c + (text[i + 1] ?? "");

        i++;

        continue;
      }

      if (c === "\"") {
        inString = false;
      }
    } else if (c === "\"") {
      inString = true;
    } else if (c === ",") {
      let j = i + 1;

      while (j < text.length && /\s/.test(text[j])) {
        j++;
      }

      if (text[j] === "}" || text[j] === "]") {
        continue;
      }
    }

    out += c;
  }

  return out;
}

/**
 * A "solution-style" tsconfig (`references` present, `include` absent, and
 * `files` an explicit empty array) compiles and checks nothing under
 * plain `-p` -- confirmed empirically: `tsc --noEmit` against this shape
 * exits 0 even with a real type error in the referenced project.
 * `"files": []` is the TS handbook's own documented way to author a
 * solution-style config (it's how you disable direct compilation), so an
 * empty `files` array must NOT disqualify -- only a real `include`, a `files`
 * array with at least one entry, or no `files` at all (tsc's default include
 * then compiles every source under the config) means this config actually
 * compiles something itself. Existence/pattern-only regex over comment-stripped text,
 * not a full JSON/JSONC parse (tsconfig permits comments/trailing commas) --
 * unanchored (no line-start requirement) so it matches equally in compact
 * single-line and pretty-printed JSON. A string VALUE that happens to contain
 * the exact literal substring `"references":` (quote-colon included) would
 * still false-match -- accepted residual risk, since tsconfig.json's own
 * fixed schema has no free-text fields where that's a realistic occurrence,
 * unlike comments, which real projects write routinely.
 *
 * @param text - Content of a tsconfig.json.
 * @returns True when the config compiles nothing itself.
 */
export function looksLikeSolutionStyleTsconfig(text: string) {
  const stripped = stripJsonComments(text);
  const hasReferences = /"references"\s*:/.test(stripped);

  if (!hasReferences) {
    return false;
  }

  const hasInclude = /"include"\s*:/.test(stripped);

  if (hasInclude) {
    return false;
  }

  const filesMatch = stripped.match(/"files"\s*:\s*\[([^\]]*)\]/);

  return !!filesMatch && filesMatch[1].trim() === "";
}
