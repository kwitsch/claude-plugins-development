import assert from "node:assert/strict";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { buildInvocation } from "../src/mcp/editorconfig.ts";
import { hasPrettierProjectConfig, shouldOverridePrintWidth } from "../src/mcp/prettier.ts";
import { cargoEdition, EXT_MAP, PRETTIER_LANGS, REGISTRY, selectFormatter } from "../src/mcp/registry.ts";
import { tmp } from "./support/plugin.ts";

const gofmt = REGISTRY.go.chain[1];
const ruff = REGISTRY.python.chain[0];
const black = REGISTRY.python.chain[1];

test("native/fixed tools always run bare regardless of editorconfig (and never carry an in-place flag: the content travels on stdin)", () => {
  assert.deepEqual(buildInvocation(gofmt, { editorconfig: { indent_style: "tab" } }), { argv: [] });
});

test("REGISTRY: every chain tool declares stdinArgs, and selectFormatter appends them after the mapped flags", () => {
  for (const entry of Object.values(REGISTRY)) {
    for (const tool of entry.chain) {
      assert.equal(typeof tool.stdinArgs, "function", `${tool.name} must declare stdinArgs`);
    }
  }

  assert.deepEqual(REGISTRY.kotlin.chain[0].okExit, [0, 1], "ktlint exits 1 after a successful format when unfixable violations remain");

  assert.equal(REGISTRY.rust.chain[0].spawnCwd, "fileDir", "rustfmt finds rustfmt.toml by walking up from cwd, so cwd must be the file's directory");

  const bin = tmp("uf-sel-bin-");

  for (const name of ["ruff", "gofmt", "rustfmt"]) {
    writeFileSync(path.join(bin, name), "#!/bin/sh\ncat\n");

    chmodSync(path.join(bin, name), 0o755);
  }

  const proj = tmp("uf-sel-proj-");

  writeFileSync(path.join(proj, ".editorconfig"), "root = true\n[*]\nmax_line_length = 88\n");

  const originalPath = process.env.PATH;

  process.env.PATH = bin;

  try {
    const py = selectFormatter(REGISTRY.python.chain, path.join(proj, "a.py"), proj);

    assert.deepEqual(py?.argv, ["format", "--quiet", "--line-length", "88", "--stdin-filename", path.join(proj, "a.py"), "-"]);

    const go = selectFormatter(REGISTRY.go.chain, path.join(proj, "a.go"), proj);

    assert.equal(go?.tool.name, "gofmt", "goimports is not on PATH, so the chain falls through to gofmt");

    assert.deepEqual(go?.argv, []);

    writeFileSync(path.join(proj, "Cargo.toml"), "[package]\nname = \"x\"\nedition = \"2021\"\n");

    const rs = selectFormatter(REGISTRY.rust.chain, path.join(proj, "a.rs"), proj);

    assert.deepEqual(rs?.argv, ["--config", "max_width=88", "--edition", "2021"], "mapped flags, then the Cargo.toml edition, then the (empty) stdin tail");
  } finally {
    process.env.PATH = originalPath;
  }
});

test("cargoEdition: nearest literal wins, workspace inheritance walks up, none -> empty", () => {
  const root = tmp("uf-cargo-");
  const crate = path.join(root, "crates", "a", "src");

  mkdirSync(crate, { recursive: true });

  assert.equal(cargoEdition(crate, root), "", "no manifest anywhere");

  writeFileSync(path.join(root, "Cargo.toml"), "[workspace]\nmembers = [\"crates/*\"]\n\n[workspace.package]\nedition = \"2024\"\n");

  writeFileSync(path.join(root, "crates", "a", "Cargo.toml"), "[package]\nname = \"a\"\nedition.workspace = true\n");

  assert.equal(cargoEdition(crate, root), "2024", "inherited: the crate manifest has no literal, the workspace root does");

  writeFileSync(path.join(root, "crates", "a", "Cargo.toml"), "[package]\nname = \"a\"\nedition = \"2018\"\n");

  assert.equal(cargoEdition(crate, root), "2018", "the nearest literal wins");

  assert.equal(cargoEdition(crate, path.join(root, "crates", "a")), "2018", "bounded at base (inclusive)");

  assert.equal(cargoEdition(path.join(root, "crates"), path.join(root, "crates")), "", "bounded: never looks above base");
});

test("black: tab indent skips; max_line_length maps", () => {
  assert.deepEqual(buildInvocation(black, { editorconfig: { indent_style: "tab" } }), { skip: true });

  assert.deepEqual(buildInvocation(black, { editorconfig: { max_line_length: 100 } }), { argv: ["--quiet", "--line-length", "100"] });
});

test("ruff: editorconfig maps line length + indent style/width", () => {
  assert.deepEqual(
    buildInvocation(ruff, {
      editorconfig: {
        max_line_length: 88,
        indent_style: "space",
        indent_size: 4,
      },
    }),
    {
      argv: ["format", "--quiet", "--line-length", "88", "--config", "format.indent-style='space'", "--config", "indent-width=4"],
    },
  );
});

test("REGISTRY: no chain tool carries npmSpec or guardPrintWidth", () => {
  for (const entry of Object.values(REGISTRY)) {
    for (const tool of entry.chain) {
      assert.equal("npmSpec" in tool, false, `${tool.name} must not carry npmSpec`);

      assert.equal("guardPrintWidth" in tool, false, `${tool.name} must not carry guardPrintWidth`);
    }
  }
});

test("EXT_MAP partitions exactly into PRETTIER_LANGS and REGISTRY keys", () => {
  for (const lang of Object.values(EXT_MAP)) {
    assert.equal(PRETTIER_LANGS.has(lang) !== Object.hasOwn(REGISTRY, lang), true, `${lang} must be in exactly one of PRETTIER_LANGS / REGISTRY`);
  }

  for (const lang of PRETTIER_LANGS) {
    assert.equal(Object.hasOwn(REGISTRY, lang), false, `${lang} must not have a REGISTRY chain`);
  }
});

test("every PRETTIER_LANGS member is reachable from at least one EXT_MAP extension", () => {
  const mapped = new Set(Object.values(EXT_MAP));

  for (const lang of PRETTIER_LANGS) {
    assert.equal(mapped.has(lang), true, `${lang} is in PRETTIER_LANGS but no EXT_MAP extension maps to it`);
  }
});

test("REGISTRY holds exactly go, kotlin, python, rust", () => {
  assert.deepEqual(Object.keys(REGISTRY).sort(), ["go", "kotlin", "python", "rust"]);
});

test("hasPrettierProjectConfig: finds .prettierrc directly in the file's dir", () => {
  const dir = tmp("uf-pc-");

  writeFileSync(path.join(dir, ".prettierrc"), "{}");

  assert.equal(hasPrettierProjectConfig(dir), true);
});

test("hasPrettierProjectConfig: finds prettier.config.mjs walking up from a nested file dir", () => {
  const root = tmp("uf-pc-");

  writeFileSync(path.join(root, "prettier.config.mjs"), "export default {};");

  const sub = path.join(root, "src", "deep");

  mkdirSync(sub, { recursive: true });

  assert.equal(hasPrettierProjectConfig(sub), true);
});

test("hasPrettierProjectConfig: top-level \"prettier\" key in package.json counts", () => {
  const dir = tmp("uf-pc-");

  writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "x", prettier: { printWidth: 100 } }));

  assert.equal(hasPrettierProjectConfig(dir), true);
});

test("hasPrettierProjectConfig: package.json WITHOUT a top-level \"prettier\" key does not count -- devDependencies listing prettier is not a config", () => {
  const dir = tmp("uf-pc-");

  writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "x", devDependencies: { prettier: "^3.9.0" } }));

  assert.equal(hasPrettierProjectConfig(dir), false);
});

test("hasPrettierProjectConfig: top-level \"prettier\" key in package.yaml counts", () => {
  const dir = tmp("uf-pc-");

  writeFileSync(path.join(dir, "package.yaml"), "name: x\nprettier:\n  printWidth: 100\n");

  assert.equal(hasPrettierProjectConfig(dir), true);
});

test("hasPrettierProjectConfig: nothing found -> false", () => {
  const dir = tmp("uf-pc-");

  assert.equal(hasPrettierProjectConfig(dir), false);
});

test("shouldOverridePrintWidth: no config -> true", () => {
  const dir = tmp("uf-sopw-a-");

  assert.equal(shouldOverridePrintWidth(path.join(dir, "a.json"), dir), true);
});

test("shouldOverridePrintWidth: .prettierrc -> false", () => {
  const dir = tmp("uf-sopw-b-");

  writeFileSync(path.join(dir, ".prettierrc"), "{}");

  assert.equal(shouldOverridePrintWidth(path.join(dir, "a.json"), dir), false);
});

test("shouldOverridePrintWidth: .editorconfig max_line_length -> false", () => {
  const dir = tmp("uf-sopw-c-");

  writeFileSync(path.join(dir, ".editorconfig"), "root = true\n[*]\nmax_line_length = 100\n");

  assert.equal(shouldOverridePrintWidth(path.join(dir, "a.json"), dir), false);
});
