const URL_REGEX = /https?:\/\/[^\s)]+(?<![.,;:!?)"'\]])/g;

const FENCE_OPEN_REGEX = /^(\s{0,3})(`{3,}|~{3,})(.*)$/;

const HEADING_REGEX = /^(#{1,6})\s+(.*)/gm;

const BULLET_REGEX = /^\s*[-*+]\s+/gm;

const PATH_REGEX = /(?:\.\/|\.\.\/|\/|[A-Za-z]:\\)[\w\-/\\.]+|[\w\-.]+[/\\][\w\-/\\.]+/g;

type Heading = [string, string];

type Validation = {
  isValid: boolean;
  errors: Array<string>;
  warnings: Array<string>;
};

function extractHeadings(text: string) {
  // oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
  return [...text.matchAll(HEADING_REGEX)].map((m): Heading => [m[1], m[2].trim()]);
}

function extractCodeBlocks(text: string) {
  const blocks: Array<string> = [];
  const lines = text.split("\n");
  let i = 0;

  while (i < lines.length) {
    const open = lines[i].match(FENCE_OPEN_REGEX);

    if (!open) {
      i++;

      continue;
    }

    const fenceChar = open[2][0];
    const fenceLen = open[2].length;
    const blockLines = [lines[i]];

    i++;

    let closed = false;

    while (i < lines.length) {
      const close = lines[i].match(FENCE_OPEN_REGEX);

      if (close && close[2][0] === fenceChar && close[2].length >= fenceLen && close[3].trim() === "") {
        blockLines.push(lines[i]);

        closed = true;

        i++;

        break;
      }

      blockLines.push(lines[i]);

      i++;
    }

    if (closed) {
      blocks.push(blockLines.join("\n"));
    }
  }

  return blocks;
}

function extractUrls(text: string) {
  return new Set(text.match(URL_REGEX) ?? []);
}

function extractPaths(text: string) {
  return new Set(text.match(PATH_REGEX) ?? []);
}

function countBullets(text: string) {
  return [...text.matchAll(BULLET_REGEX)].length;
}

function extractInlineCodes(text: string, codeBlocks: Array<string>) {
  let stripped = text;

  for (const block of codeBlocks) {
    stripped = stripped.split(block).join("");
  }

  return [...stripped.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
}

function headingsEqual(a: Array<Heading>, b: Array<Heading>) {
  return a.length === b.length && a.every((h, i) => h[0] === b[i][0] && h[1] === b[i][1]);
}

function arraysEqual(a: Array<string>, b: Array<string>) {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

// oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
export function validate(origText: string, compText: string): Validation {
  const errors: Array<string> = [];
  const warnings: Array<string> = [];

  const h1 = extractHeadings(origText);
  const h2 = extractHeadings(compText);

  if (h1.length !== h2.length) {
    errors.push(`Heading count mismatch: ${h1.length} vs ${h2.length}`);
  }

  if (!headingsEqual(h1, h2)) {
    warnings.push("Heading text/order changed");
  }

  const c1 = extractCodeBlocks(origText);
  const c2 = extractCodeBlocks(compText);

  if (!arraysEqual(c1, c2)) {
    errors.push("Code blocks not preserved exactly");
  }

  const u1 = extractUrls(origText);
  const u2 = extractUrls(compText);

  if (u1.size !== u2.size || [...u1].some((u) => !u2.has(u))) {
    const lost = [...u1].filter((u) => !u2.has(u));
    const added = [...u2].filter((u) => !u1.has(u));

    errors.push(`URL mismatch: lost=${JSON.stringify(lost)}, added=${JSON.stringify(added)}`);
  }

  const p1 = extractPaths(origText);
  const p2 = extractPaths(compText);

  if (p1.size !== p2.size || [...p1].some((p) => !p2.has(p))) {
    const lost = [...p1].filter((p) => !p2.has(p));
    const added = [...p2].filter((p) => !p1.has(p));

    warnings.push(`Path mismatch: lost=${JSON.stringify(lost)}, added=${JSON.stringify(added)}`);
  }

  const b1 = countBullets(origText);
  const b2 = countBullets(compText);

  if (b1 > 0 && Math.abs(b1 - b2) / b1 > 0.15) {
    warnings.push(`Bullet count changed too much: ${b1} -> ${b2}`);
  }

  const ic1 = extractInlineCodes(origText, c1);
  const ic2 = extractInlineCodes(compText, c2);
  const count1 = new Map<string, number>();

  for (const c of ic1) {
    count1.set(c, (count1.get(c) ?? 0) + 1);
  }

  const count2 = new Map<string, number>();

  for (const c of ic2) {
    count2.set(c, (count2.get(c) ?? 0) + 1);
  }

  const sameCounts = count1.size === count2.size && [...count1.entries()].every(([code, n]) => count2.get(code) === n);

  if (!sameCounts) {
    const lost: Array<string> = [];

    for (const [code, count] of count1.entries()) {
      const other = count2.get(code);

      if (other === undefined) {
        lost.push(code);
      } else if (other < count) {
        lost.push(`${code} (lost ${count - other} of ${count} occurrences)`);
      }
    }

    const added = [...count2.keys()].filter((c) => !count1.has(c));

    if (lost.length) {
      errors.push(`Inline code lost: ${JSON.stringify(lost)}`);
    }

    if (added.length) {
      warnings.push(`Inline code added: ${JSON.stringify(added)}`);
    }
  }

  return { isValid: errors.length === 0, errors, warnings };
}
