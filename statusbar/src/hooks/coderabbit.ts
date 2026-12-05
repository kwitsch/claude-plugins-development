function parse(text: string) {
  try {
    return { value: JSON.parse(text) as unknown };
  } catch {
    return undefined;
  }
}

function jsonValues(stdout: string) {
  const whole = parse(stdout.trim());

  if (whole !== undefined) {
    return [whole.value];
  }

  const out: Array<unknown> = [];

  for (const line of stdout.split("\n")) {
    const parsed = parse(line.trim());

    if (parsed !== undefined) {
      out.push(parsed.value);
    }
  }

  return out;
}

/**
 * The paths where a binary may be, in lookup order: each absolute `PATH` directory (relative entries are skipped: a binary planted in the project must not run), then `<home>/.local/bin` (a copy of
 * taskflow's `binaryCandidates`; plugins import no code from each other).
 *
 * @param name - The binary name.
 * @param pathVar - The `PATH` value, `undefined` when unset.
 * @param home - The home directory, `undefined` when unknown.
 * @returns `<dir>/<name>` per directory, relative and empty directories skipped, duplicates dropped.
 */
export function binaryCandidates(name: string, pathVar: string | undefined, home: string | undefined) {
  const dirs = (pathVar ?? "").split(":").filter((d) => d.startsWith("/"));

  if (home) {
    dirs.push(`${home}/.local/bin`);
  }

  return [...new Set(dirs.map((d) => `${d.replace(/\/+$/, "")}/${name}`))];
}

/**
 * The included reviews CodeRabbit still allows, read from `coderabbit usage --agent`: the output as one JSON value,
 * else each non-empty line as one (NDJSON); the first `includedReviews.remaining` that is a non-negative integer.
 *
 * @param stdout - The command's output.
 * @returns The number, or `undefined` when no value qualifies.
 */
export function reviewsRemaining(stdout: string) {
  for (const v of jsonValues(stdout)) {
    const remaining = remainingOf(v);

    if (typeof remaining === "number" && Number.isInteger(remaining) && remaining >= 0) {
      return remaining;
    }
  }

  return undefined;
}

function remainingOf(v: unknown) {
  if (typeof v !== "object" || v === null || !("includedReviews" in v)) {
    return undefined;
  }

  const reviews = v.includedReviews;

  if (typeof reviews !== "object" || reviews === null || Array.isArray(reviews) || !("remaining" in reviews)) {
    return undefined;
  }

  return reviews.remaining;
}
