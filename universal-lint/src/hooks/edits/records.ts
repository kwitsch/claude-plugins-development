import { hashPath } from "../core/digest.js";
import type { PostToolUseHookInput } from "../core/hook-types.js";
import type { EditHunk } from "./hunks.js";

/** Handle of the journal record a lint wrote for its own edit (F34). */
export interface EditRecord {
  /** `hashPath` of the file's real path: the record files of one file share this prefix. */
  key: string;
  /** Name of the record in the journal map: `<key>-<seq 12 digits>-<ms 15 digits>-<owner>.json`, sorting in append order (the sequence number first: the wall clock can step back). */
  name: string;
}

/** One journal record as stored in the server's memory: an edit of a file that no report has covered yet. */
export interface PendingRecord {
  /** The edit's hunks, null when the whole file counts as edited (Write, FileChanged, malformed patch). */
  hunks: Array<EditHunk> | null;
  /** The lines the edit changed (`editRanges`), null when the whole file counts as edited. */
  ranges: Array<[number, number]> | null;
  /** Digest of the content after the edit, null when unknown. */
  digest: string | null;
  /** Digest of the content the hunks apply to, null when unknown or without hunks. */
  before: string | null;
  /** Lexical path of the edited file. */
  fp: string;
  /** Payload cwd of the edit (spawn cwd and config search root of its lint). */
  cwd: string;
}

export const journal = new Map<string, PendingRecord>();

export const activity = new Map<string, number>();

const stringOrEmpty = (v: unknown) => (typeof v === "string" ? v : "");

/**
 * The journal owner of a payload: the session and, inside a subagent, the agent. Findings are reported to the owner
 * of the edit only (F40): the main conversation's by its own lints and the Stop sweep, a subagent's by SubagentStop.
 *
 * @param args - Any hook payload.
 * @returns 16 hex characters, the last segment of the owner's record names.
 */
export function ownerOf(args: PostToolUseHookInput | undefined) {
  return hashPath(`${stringOrEmpty(args?.session_id)}\0${stringOrEmpty(args?.agent_id)}`).slice(0, 16);
}
