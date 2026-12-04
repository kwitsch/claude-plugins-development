import cloudflare from "@cloudflare/oxlint-config";
import landmines from "@interfere/landmines/configs/all.json" with { type: "json" };
import { defineConfig } from "oxlint";
import type { OxlintConfig } from "oxlint";

const debt = {
  "landmines/no-comments": "off", // 3866
  "landmines/no-explicit-return-types": "off", // 950
  "landmines/no-cold-start-in-test": "off", // 578
  "typescript/no-unsafe-type-assertion": "off", // 366
  "quality/no-unsafe-dictionary-type": "off", // 229
  "quality/no-unknown-returns": "off", // 113
  "landmines/test-file-names": "off", // 97
  "quality/no-known-value-widening": "off", // 94
  "unicorn/consistent-function-scoping": "off", // 77
  "landmines/test-dir-only-cross-functional": "off", // 43
  "landmines/colocated-tests": "off", // 37
  "landmines/no-test-doubles": "off", // 28
  "landmines/max-exports-per-module": "off", // 27
  "landmines/no-scripts-directory": "off", // 17
  "landmines/package-scripts": "off", // 9
  "landmines/declared-test-inputs": "off", // 9
  "landmines/max-file-lines": "off", // 6
  "landmines/no-github-scripts": "off", // 1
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
  ],
  rules: {
    ...debt,
    // the repo's own assertion helpers (taskflow `expectHas`/`expectLacks`, ships.test `expectSet`) and node:assert count as assertions
    "vitest/expect-expect": ["error", { assertFunctionNames: ["expect", "expect*", "assert", "assert.*"] }],
    "no-case-declarations": "error",
    "no-empty": "error",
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
      // command-line entry points: stdout/stderr is their interface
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
      // these tests run through the kit's own `test` (the engine under test), which the vitest rules do not recognise
      files: ["development/vitest/claude-engine/tests/**"],
      rules: { "vitest/no-standalone-expect": "off" },
    },
    {
      files: ["*/tests/**", "*/claude-tests/**"],
      rules: relaxedInTests,
    },
  ],
});
