import { existsSync } from "node:fs";
import path from "node:path";
import type { Finding } from "../core/hook-types.js";
import { ANSI_SGR_RE } from "../core/report-text.js";

const LOC_PATH_RE = /(?<![^\s:()[\]'"])(?<path>[^\s:()[\]'"]+\.[A-Za-z0-9]+)[:(](?<line>\d+)(?:[:,]\d+)?/;

const LOC_ROW_RE = /^\s*(?<line>\d+):\d+\s/;

const LOC_SHELLCHECK_RE = /^In .+ line (?<line>\d+):/;

const SHELLCHECK_GCC_RE = /:\d+:\d+: (?:error|warning|info|style|note): /;

const CODE_FRAME_RE = /^\s*\d*\s*[|│]/;

const PARSE_ERROR_RE = /pars(?:e|ing) error|syntax ?error|unexpected (?:token|end|eof|character|indent)|unterminated|unclosed|end of (?:file|input)|\berror: expected\b|\b(?:TS1|SC1)\d{3}\b/i;

/**
 * Drop the diagnostics of `finding` located in `resolved` outside `ranges`. Text is split into blank-line paragraphs;
 * a paragraph's located lines start segments that carry the unlocated lines after them (lines before the first one
 * are the preamble). Own-file misses are dropped unless the segment or the preamble reads as a parse error
 * (`PARSE_ERROR_RE`); hits and foreign locations (a path not tied to `resolved`) are kept
 * and reportable. A paragraph whose segments are all dropped loses its preamble too; unlocated paragraphs are kept but
 * not reportable. existsSync results are memoized per call.
 *
 * @param finding - One tool's finding.
 * @param ranges - Inclusive 0-based edited line ranges, or null when every line counts as edited.
 * @param resolved - Absolute path of the edited file.
 * @returns The finding with only the kept text, `finding` itself when no line is located (unknown format, fail open),
 *   or null when nothing reportable remains.
 */
export function gateFinding(finding: Finding, ranges: Array<[number, number]> | null, resolved: string) {
  const seen = new Map<string, boolean>();

  const exists = (abs: string) => {
    let found = seen.get(abs);

    if (found === undefined) {
      found = existsSync(abs);

      seen.set(abs, found);
    }

    return found;
  };

  const hit = (line: number) => (ranges === null || ranges.some(([s, e]) => s <= line - 1 && line - 1 <= e) ? "hit" : "miss");

  const classify = (raw: string) => {
    const plain = raw.replaceAll(ANSI_SGR_RE, "");

    if (finding.tool === "shellcheck" && !SHELLCHECK_GCC_RE.test(plain)) {
      const sc = LOC_SHELLCHECK_RE.exec(plain);

      return sc?.groups ? hit(Number(sc.groups.line)) : null;
    }

    if (CODE_FRAME_RE.test(plain)) {
      return null;
    }

    const row = LOC_ROW_RE.exec(plain);

    if (row?.groups) {
      return hit(Number(row.groups.line));
    }

    const a = LOC_PATH_RE.exec(plain);

    if (a?.groups) {
      const p = path.normalize(a.groups.path);
      const abs = path.resolve(finding.base, p);
      const own = abs === resolved || (!path.isAbsolute(p) && resolved.endsWith(path.sep + p) && !exists(abs));

      return own ? hit(Number(a.groups.line)) : "foreign";
    }

    const b = LOC_SHELLCHECK_RE.exec(plain);

    return b?.groups ? hit(Number(b.groups.line)) : null;
  };

  let located = false;
  let reportable = false;
  const kept: Array<string> = [];

  for (const para of finding.text.split(/\n\s*\n/)) {
    const lines = para.split("\n");
    const kinds = lines.map(classify);
    const starts = kinds.flatMap((k, i) => (k === null ? [] : [i]));

    if (starts.length === 0) {
      kept.push(para);

      continue;
    }

    located = true;

    const out = lines.slice(0, starts[0]);
    let any = false;
    const preambleParse = PARSE_ERROR_RE.test(out.join("\n"));

    starts.forEach((start, n) => {
      const seg = lines.slice(start, starts[n + 1] ?? lines.length);

      if (kinds[start] === "miss" && !(preambleParse || PARSE_ERROR_RE.test(seg.join("\n")))) {
        return;
      }

      out.push(...seg);

      any = true;
    });

    if (any) {
      kept.push(out.join("\n"));

      reportable = true;
    }
  }

  if (!located) {
    return finding;
  }

  return reportable ? { ...finding, text: kept.join("\n\n") } : null;
}
