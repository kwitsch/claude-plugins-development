#!/usr/bin/env node
import { readManifestVersion, serveMcp } from "@shared/mcp-core.js";
import type { ToolDef } from "@shared/mcp-core.js";
import { bashFinished, bashStarted, drainNotices } from "./bash.js";
import { cwdChanged, worktreeEntered, worktreeExited } from "./cwd-state.js";
import type { HookInput, HookInputs } from "./hook-input-types.js";
import { disposeLsp } from "./lsp-clients.js";
import { formatPre } from "./pre.js";
import type { HookResult } from "./result.js";
import { fileChanged, fileWritten } from "./write.js";

type Tools = { [K in keyof HookInputs]: ToolDef<HookInput<K>, HookResult> };

const TOOLS: Tools = {
  format_pre: {
    description: "PreToolUse Write|Edit: format the write/edit with the project's dprint config via `dprint lsp` before it lands (updatedInput; Edit stays a minimal range-bounded diff).",
    handler: formatPre,
  },
  cwd_changed: {
    description: "CwdChanged: use the new working directory for this session/agent's later format_pre calls.",
    handler: cwdChanged,
  },
  worktree_entered: {
    description: "PostToolUse EnterWorktree: CwdChanged does not fire for it, so capture the worktree path here for later format_pre calls.",
    handler: worktreeEntered,
  },
  worktree_exited: {
    description: "PostToolUse ExitWorktree: switch later format_pre calls back to the cwd from before EnterWorktree.",
    handler: worktreeExited,
  },
  file_written: {
    description: "PostToolUse Write|Edit: remember the written content so file_changed leaves Edit/Write results alone.",
    handler: fileWritten,
  },
  file_changed: {
    description: "FileChanged: format a watched file inside the cwd on disk after a change not made by Edit/Write.",
    handler: fileChanged,
  },
  bash_started: {
    description: "PreToolUse Bash: remember when the Bash call started, for bash_finished.",
    handler: bashStarted,
  },
  bash_finished: {
    description: "PostToolUse and PostToolUseFailure Bash: format the watched files the Bash call changed and tell the model its tool output predates the formatting.",
    handler: bashFinished,
  },
  drain_notices: {
    description: "PreToolUse and UserPromptSubmit: tell the model once about files file_changed reformatted since the last notice.",
    handler: drainNotices,
  },
};

serveMcp({ name: "dprint-hooks", version: readManifestVersion(import.meta.url), tools: TOOLS, onClose: disposeLsp });
