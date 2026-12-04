import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { test } from "vitest";
import { bundledPluginsFor } from "../src/mcp/prettier-plugins.ts";
import { formatInProcess } from "../src/mcp/prettier.ts";
import { PRETTIER_LANGS } from "../src/mcp/registry.ts";
import { tmp } from "./support/plugin.ts";

const MD_FENCES = "# t\n\n```sh\necho    hi\n```\n\n```java\nclass A {  }\n```\n\n```php\n<?php  echo \"hi\";\n```\n";
const MD_FENCES_FORMATTED = "# t\n\n```sh\necho hi\n```\n\n```java\nclass A {}\n```\n\n```php\n<?php echo \"hi\";\n```\n";

const CASES = [
  ["a.sh", "shell", "echo  hi", "echo hi\n"],
  ["a.bash", "shell", "echo  hi", "echo hi\n"],
  ["A.java", "java", "class A {  }", "class A {}\n"],
  ["a.php", "php", "<?php  echo \"hi\";", "<?php echo \"hi\";\n"],
  ["a.less", "less", "@c:  red;\n.a{color:@c}\n", "@c: red;\n.a {\n  color: @c;\n}\n"],
  ["a.html", "html", "<div>   <p>hi</p>   </div>", "<div><p>hi</p></div>\n"],
  ["a.htm", "html", "<div>   <p>hi</p>   </div>", "<div><p>hi</p></div>\n"],
  ["a.vue", "vue", "<template><p>hi</p></template>\n\n<script setup>\nlet x=1\n</script>", "<template><p>hi</p></template>\n\n<script setup>\nlet x = 1;\n</script>\n"],
  ["a.graphql", "graphql", "query   Q {  a }", "query Q {\n  a\n}\n"],
  ["a.gql", "graphql", "query   Q {  a }", "query Q {\n  a\n}\n"],
  ["a.md", "markdown", MD_FENCES, MD_FENCES_FORMATTED],
];

test("formatInProcess formats every bundled-plugin and newly-routed language", async () => {
  const cwd = tmp("uf-bundled-");

  for (const [file, lang, src, expected] of CASES) {
    const out = await formatInProcess(src, path.join(cwd, file), cwd, lang);

    assert.equal(out, expected, `${file} must be formatted by the bundled prettier`);

    assert.notEqual(out, src, `${file} must actually change`);
  }
});

test("a bundled plugin that cannot parse its input throws (the fail-open precondition)", async () => {
  const cwd = tmp("uf-bundled-bad-");

  await assert.rejects(() => formatInProcess("if [ ; then\n", path.join(cwd, "bad.sh"), cwd, "shell"));

  await assert.rejects(() => formatInProcess("class {{{\n", path.join(cwd, "bad.java"), cwd, "java"));

  await assert.rejects(() => formatInProcess("<?php class {{{\n", path.join(cwd, "bad.php"), cwd, "php"));
});

test("importing the bundle arms the unhandledRejection guard", () => {
  const armed = process.listeners("unhandledRejection").filter((fn) => String(fn).includes("[universal-format]"));

  assert.equal(armed.length, 1, "prettier.ts must arm exactly one process-level unhandledRejection handler");
});

const TRIO = ["java", "php", "shell"];

interface PluginTable {
  [lang: string]: Array<string>;
}

const EXPECTED_PLUGINS: PluginTable = { java: ["java"], php: ["php"], shell: ["shell"], markdown: TRIO };

test("bundledPluginsFor: own plugin for java/php/shell, all three for Markdown, none otherwise (a plain host file included)", () => {
  for (const lang of [...PRETTIER_LANGS, "kotlin", "nope"]) {
    assert.deepEqual(bundledPluginsFor(lang, "const a = 1;\n"), EXPECTED_PLUGINS[lang] ?? [], lang);
  }
});

test("bundledPluginsFor: a Markdown-embedding host loads the trio only when its source names md/markdown", () => {
  for (const lang of ["jsts", "html", "vue"]) {
    assert.deepEqual(bundledPluginsFor(lang, "const a = 1;\n"), [], `${lang} without a token`);

    assert.deepEqual(bundledPluginsFor(lang, "const doc = md`# T`;\n"), TRIO, `${lang} with an md tag`);

    assert.deepEqual(bundledPluginsFor(lang, "<script type=\"text/markdown\"></script>\n"), TRIO, `${lang} with text/markdown`);
  }

  assert.deepEqual(bundledPluginsFor("json", "{ \"md\": 1 }\n"), [], "a non-host never loads the trio, token or not");
});

test("shell: a project opting into experimentalWasm is formatted through main.wasm", async () => {
  const cwd = tmp("uf-sh-wasm-");

  writeFileSync(path.join(cwd, ".prettierrc"), "{ \"experimentalWasm\": true }\n");

  assert.equal(await formatInProcess("echo    hi\n", path.join(cwd, "a.sh"), cwd, "shell"), "echo hi\n");
});

const FENCE = "```sh\necho    hi\n```";

const EMBEDDED_MARKDOWN_HOSTS = [
  ["a.ts", "jsts", "const doc = md`\n# T\n\n" + FENCE.replaceAll("`", "\\`") + "\n`;\n"],
  ["a.html", "html", "<script type=\"text/markdown\">\n" + FENCE + "\n</script>\n"],
  ["a.vue", "vue", "<docs lang=\"markdown\">\n" + FENCE + "\n</docs>\n"],
];

test("hosts that embed Markdown still format a fenced shell block through the bundled plugin", async () => {
  const cwd = tmp("uf-embed-");

  for (const [file, lang, src] of EMBEDDED_MARKDOWN_HOSTS) {
    const out = await formatInProcess(src, path.join(cwd, file), cwd, lang);

    assert.ok(out.includes("echo hi"), `${file}: the fenced block inside the embedded Markdown must be formatted; got ${JSON.stringify(out)}`);
  }
});
