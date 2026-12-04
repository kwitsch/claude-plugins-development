const SCRIPT_HEAD = /^(?:test|tests|lint|build|typecheck|type-check|check|test:[\w:-]+|lint:[\w:-]+)$/;
const UNSAFE_WORD = /^(?:(?:auto)?fix|write|format|update|u|watch|dev|serve|ui|open|debug)$/;

/**
 * Whether a package.json script is safe to run unasked.
 *
 * @param name - The script name.
 * @returns True for an allowlisted name none of whose words (split at `:`, `-`, `_` and camelCase humps, also after an acronym run as in `CSSFix`) is in {@link UNSAFE_WORD}.
 */
export function isSafeScript(name: string) {
  return SCRIPT_HEAD.test(name) && !name.split(/[:_-]|(?<=[a-z\d])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])/).some((w) => UNSAFE_WORD.test(w.toLowerCase()));
}

/** Makefile targets safe to run unasked. */
export const SAFE_MAKE = /^(test|tests|check|lint|build|typecheck)$/;

const UNSAFE_PATH = /(^|\/)(tmp|private\/tmp|private\/var\/folders|var\/folders)\/|\/\.claude\/|\/tasks\/[^/]+\.output$|\.output$|\.jsonl$/i;
const TRANSCRIPT = /\/tasks\/[^/]+\.output$|\.output$|\.jsonl$/i;
const CLAUDE_CONFIG = /\/\.claude\.json(?:$|[.~-])|\/\.claude\/(?:projects\/|(?:\.credentials|settings(?:\.local)?)\.json(?:$|[.~-]))/i;
/**
 * Whether a file may be offered as a Read candidate: never one with a `..` segment, which can leave the project
 * while still starting with the cwd.
 *
 * @param file - The absolute path.
 * @param cwd - The project directory.
 * @returns Whether it is safe to offer.
 */
export const isSafeToOffer = (file: string, cwd?: string) => !/(^|\/)\.\.(\/|$)/.test(file) && !CLAUDE_CONFIG.test(file) && (cwd && file.startsWith(`${cwd}/`) ? !TRANSCRIPT.test(file) : !UNSAFE_PATH.test(file));

/**
 * `p` as an absolute path under `cwd`, with `.` segments removed, so spellings of one file compare equal.
 *
 * @param cwd - The project directory.
 * @param p - A path as written.
 * @returns The absolute path.
 */
export const absolute = (cwd: string, p: string) => (p.startsWith("/") ? p : `${cwd}/${p}`).replaceAll(/\/(?:\.\/)+/g, "/");
