import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { promisify, TextDecoder } from "node:util";

export const written = new Map<string, string>();

export const digest = (text: string) => createHash("sha256").update(text).digest("base64");

export const errText = (e: unknown) => e instanceof Error ? e.message : String(e);

export const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

export const execFileAsync = promisify(execFile);
