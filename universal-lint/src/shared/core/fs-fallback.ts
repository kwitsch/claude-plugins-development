import { lstatSync, readFileSync, realpathSync, writeFileSync } from "node:fs";

/**
 * The real path of a path.
 *
 * @param file - The path.
 * @returns The real path, or undefined when it does not resolve.
 */
export function realPathOrUndefined(file: string) {
  try {
    return realpathSync(file);
  } catch {
    return undefined;
  }
}

/**
 * The text of a file.
 *
 * @param file - The path.
 * @returns The text, or undefined when the file cannot be read.
 */
export function readTextOrUndefined(file: string) {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return undefined;
  }
}

/**
 * How long ago a file changed.
 *
 * @param file - The path.
 * @returns The age in ms, or undefined when the file does not exist.
 */
export function ageMsOrUndefined(file: string) {
  try {
    return Date.now() - lstatSync(file).mtimeMs;
  } catch {
    return undefined;
  }
}

/**
 * Creates or empties a file.
 *
 * @param file - The path.
 * @returns Whether it was written.
 */
export function touched(file: string) {
  try {
    writeFileSync(file, "");

    return true;
  } catch {
    return false;
  }
}
