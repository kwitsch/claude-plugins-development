import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = process.cwd();
const tmp = mkdtempSync(join(tmpdir(), "plugin-test-"));

try {
  cpSync(join(root, "plugin"), tmp, { recursive: true });

  mkdirSync(join(tmp, "test"));

  cpSync(join(root, "claude-tests"), join(tmp, "test"), { recursive: true });

  const r = spawnSync("claude", ["plugin", "test", tmp], { stdio: ["ignore", "inherit", "inherit"] });

  if (r.error) {
    process.stderr.write(`plugin-test: cannot run claude: ${r.error.message}\n`);
  }

  process.exitCode = r.status ?? 1;
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
