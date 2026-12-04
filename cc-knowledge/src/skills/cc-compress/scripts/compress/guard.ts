import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { basename, dirname, extname, resolve, sep } from "node:path";

const SENSITIVE_BASENAME_REGEX = /^(\.env(\..+)?|\.netrc|id_(rsa|dsa|ecdsa|ed25519)(\.pub)?|authorized_keys|known_hosts|.*\.(pem|key|p12|pfx|crt|cer|jks|keystore|asc|gpg))$/i;

const SENSITIVE_PATH_COMPONENTS = new Set([".ssh", ".aws", ".gnupg", ".kube", ".docker"]);

const SENSITIVE_NAME_TOKENS = ["secret", "credential", "password", "passwd", "apikey", "accesskey", "token", "privatekey"];

export function isSensitivePath(filepath: string) {
  const name = basename(filepath);

  if (SENSITIVE_BASENAME_REGEX.test(name)) {
    return true;
  }

  const parts = filepath.split(sep).map((p) => p.toLowerCase());

  if (parts.some((p) => SENSITIVE_PATH_COMPONENTS.has(p))) {
    return true;
  }

  const lowered = name.toLowerCase().replaceAll(/[_\-\s.]/g, "");

  return SENSITIVE_NAME_TOKENS.some((tok) => lowered.includes(tok));
}

export function shouldCompress(filepath: string) {
  if (basename(filepath).toLowerCase().endsWith(".original.md")) {
    return false;
  }

  return extname(filepath).toLowerCase() === ".md";
}

export function isGitRecoverable(filepath: string) {
  const dir = dirname(filepath);

  try {
    execFileSync("git", ["-C", dir, "ls-files", "--error-unmatch", "--", filepath], { stdio: "ignore" });
  } catch {
    return false;
  }

  let status: string;

  try {
    status = execFileSync("git", ["-C", dir, "status", "--porcelain", "--", filepath], { encoding: "utf8" });
  } catch {
    return false;
  }

  return status.trim() === "";
}

export function backupPathFor(filepath: string, backupRoot: string) {
  const dir = dirname(filepath);
  const parentName = basename(dir);
  const hash = createHash("sha256").update(dir).digest("hex").slice(0, 8);
  const stem = basename(filepath, extname(filepath));

  return resolve(backupRoot, `${parentName}-${hash}`, `${stem}.original.md`);
}
