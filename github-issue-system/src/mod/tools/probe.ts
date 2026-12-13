import type { Io, Memory } from "../io.js";
import { LIMITS } from "../limits.js";
import { cut, printable } from "../text.js";

const call = { timeoutMs: LIMITS.CALL_TIMEOUT_MS };

/**
 * Probes `copilot --version` once per activation: the reviewer is Copilot only when it is installed.
 *
 * @param io - The io.
 * @param mem - The memory.
 */
export async function probeCopilot(io: Io, mem: Memory) {
  if (mem.tools.copilot === "unknown") {
    mem.tools.copilot = (await io.run(["copilot", "--version"], call)).code === 0 ? "ok" : "missing";
  }
}

/**
 * Probes whether gh can reach GitHub as the active account (`gh api user`, the call `on` makes too; `gh auth status`
 * would also fail for a broken token of another account) and records the answer in the tool state.
 *
 * @param io - The io.
 * @param mem - The memory.
 * @returns True when gh is installed and authenticated.
 */
export async function probeGh(io: Io, mem: Memory) {
  const r = await io.run(["gh", "api", "user", "--jq", ".login"], call);

  mem.tools.gh = r.code === 0 ? "ok" : "down";
  mem.tools.ghDetail = r.code === 0 ? "" : cut(printable(r.stderr.trim().split("\n")[0] ?? "", false), 80);

  return r.code === 0;
}
