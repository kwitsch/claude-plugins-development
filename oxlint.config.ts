import cloudflare from "@cloudflare/oxlint-config";
import landmines from "@interfere/landmines/configs/all.json" with { type: "json" };
import { defineConfig } from "oxlint";
import type { OxlintConfig } from "oxlint";

const debt = {
  "landmines/no-scripts-directory": "off",
  "landmines/package-scripts": "off",
  "landmines/no-github-scripts": "off",
} as const;

const relaxedInTests = {
  "typescript/no-unsafe-member-access": "off",
  "typescript/no-unsafe-call": "off",
  "typescript/no-unsafe-assignment": "off",
  "typescript/no-unsafe-argument": "off",
  "typescript/no-unsafe-return": "off",
  "typescript/require-await": "off",
} as const;

export default defineConfig({
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the preset is imported as plain JSON
  extends: [cloudflare, landmines as OxlintConfig],
  env: { ...cloudflare.env, builtin: true, node: true },
  plugins: ["eslint", "typescript"],
  categories: { correctness: "error" },
  options: { typeAware: true, typeCheck: true },
  ignorePatterns: [
    ...(cloudflare.ignorePatterns ?? []),
    ".claude/**",
    "**/plugin/**",
    "**/*.workflow.js",
    "**/hook-inputs.d.ts",
    // Vitest-only register fakes intentionally do not model the generated `On` overload.
    "dprint/src/notice.test.ts",
    "jevfort/src/hooks/own-call-check.test.ts",
    "taskflow/src/hooks/abandoned.test.ts",
    "taskflow/src/hooks/own-call-check.test.ts",
    // Fixtures do not match the generated claude-code/testing contract yet; keep type-checked elsewhere.
    "**/claude-tests/**",
    "development/types/claude-code.d.ts",
  ],
  rules: {
    ...debt,
    "vitest/expect-expect": ["error", { assertFunctionNames: ["expect", "expect*", "assert", "assert.*"] }],
    "no-case-declarations": "error",
    "no-empty": ["error", { allowEmptyCatch: true }],
    "no-fallthrough": "error",
    "no-prototype-builtins": "error",
    "no-regex-spaces": "error",
    "no-unexpected-multiline": "error",
    "preserve-caught-error": "error",
    "no-var": "error",
    "prefer-const": "error",
    "prefer-rest-params": "error",
    "prefer-spread": "error",
    "no-array-constructor": "error",
    "typescript/ban-ts-comment": "error",
    "typescript/no-empty-object-type": "error",
    "typescript/no-explicit-any": "error",
    "typescript/no-misused-promises": "error",
    "typescript/no-namespace": "error",
    "typescript/no-require-imports": "error",
    "typescript/no-unnecessary-type-assertion": "error",
    "typescript/no-unnecessary-type-constraint": "error",
    "typescript/no-unsafe-argument": "error",
    "typescript/no-unsafe-assignment": "error",
    "typescript/no-unsafe-call": "error",
    "typescript/no-unsafe-enum-comparison": "error",
    "typescript/no-unsafe-function-type": "error",
    "typescript/no-unsafe-member-access": "error",
    "typescript/no-unsafe-return": "error",
    "typescript/only-throw-error": "error",
    "typescript/prefer-promise-reject-errors": "error",
    "typescript/require-await": "error",
    "typescript/restrict-plus-operands": "error",
    "typescript/no-misused-spread": "off",
  },
  overrides: [
    {
      files: ["jev-api/test/live.test.ts"],
      rules: { "landmines/test-dir-only-cross-functional": "off", "landmines/colocated-tests": "off", "landmines/no-flake-masking": "off" },
    },
    {
      files: ["development/scripts/test/ships.test.ts", "*/vitest.config.ts"],
      rules: { "landmines/declared-test-inputs": "off" },
    },
    {
      files: ["jevfort/src/hooks/register.ts"],
      rules: { "landmines/max-file-lines": "off" },
    },
    {
      files: [
        "cc-knowledge/test/update-cc-references.test.ts",
        "development/scripts/test/ships.test.ts",
        "development/shared/test/mcp-core.test.ts",
        "dprint/src/mcp/mcp-format.test.ts",
        "jev-api/src/mcp/haiku.test.ts",
        "jev-api/src/mcp/serve.test.ts",
      ],
      rules: { "landmines/no-cold-start-in-test": "off" },
    },
    {
      files: ["**/*.test.ts", "**/test/**", "*/claude-tests/**"],
      rules: { "landmines/no-explicit-return-types": "off" },
    },
    {
      files: [
        "cc-knowledge/src/skills/*/scripts/*.ts",
        "development/scripts/*.ts",
        "jevfort/scripts/*.ts",
        "universal-format/src/skills/universal-format/format-files.ts",
        "universal-lint/scripts/*.ts",
        "universal-lint/src/skills/universal-lint/lint-files.ts",
      ],
      rules: { "no-console": "off" },
    },
    {
      files: ["**/test/**", "**/*.test.ts", "*/claude-tests/**"],
      rules: relaxedInTests,
    },
  ],
});
