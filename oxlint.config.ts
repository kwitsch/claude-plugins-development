import cloudflare from "@cloudflare/oxlint-config";
import landmines from "@interfere/landmines/configs/all.json" with { type: "json" };
import { defineConfig, type OxlintConfig } from "oxlint";

const debt = {
  "landmines/padding-between-statements": "off", // 13869
  "landmines/no-comments": "off", // 3866
  "curly": "off", // 1544
  "landmines/no-explicit-return-types": "off", // 950
  "typescript/array-type": "off", // 883
  "landmines/no-cold-start-in-test": "off", // 578
  "typescript/no-unsafe-type-assertion": "off", // 366
  "quality/no-unsafe-dictionary-type": "off", // 229
  "unicorn/numeric-separators-style": "off", // 184
  "vitest/expect-expect": "off", // 120
  "quality/no-unknown-returns": "off", // 113
  "landmines/test-file-names": "off", // 97
  "quality/no-known-value-widening": "off", // 94
  "no-promise-executor-return": "off", // 87
  "no-console": "off", // 85
  "unicorn/consistent-function-scoping": "off", // 77
  "unicorn/catch-error-name": "off", // 71
  "unicorn/prefer-string-raw": "off", // 64
  "import/consistent-type-specifier-style": "off", // 54
  "landmines/no-fixed-sleep": "off", // 48
  "landmines/test-dir-only-cross-functional": "off", // 43
  "landmines/colocated-tests": "off", // 37
  "vitest/no-standalone-expect": "off", // 34
  "landmines/no-test-doubles": "off", // 28
  "landmines/max-exports-per-module": "off", // 27
  "vitest/valid-expect": "off", // 25
  "unicorn/prefer-string-replace-all": "off", // 24
  "quality/no-conditional-empty-object-spread": "off", // 23
  "landmines/no-flake-masking": "off", // 22
  "quality/no-chained-type-assertions": "off", // 21
  "landmines/no-scripts-directory": "off", // 17
  "landmines/no-conditional-expect": "off", // 17
  "unicorn/no-hex-escape": "off", // 17
  "unicorn/prefer-import-meta-properties": "off", // 16
  "landmines/no-silent-catch": "off", // 15
  "vitest/no-conditional-expect": "off", // 12
  "quality/no-object-parameters": "off", // 11
  "unicorn/prefer-single-call": "off", // 11
  "landmines/no-cold-import-in-test": "off", // 11
  "vitest/valid-title": "off", // 10
  "landmines/package-scripts": "off", // 9
  "landmines/declared-test-inputs": "off", // 9
  "quality/no-array-filter-map": "off", // 8
  "typescript/no-non-null-assertion": "off", // 7
  "landmines/max-file-lines": "off", // 6
  "typescript/consistent-type-imports": "off", // 5
  "eqeqeq": "off", // 4
  "unicorn/prefer-at": "off", // 4
  "typescript/use-unknown-in-catch-callback-variable": "off", // 4
  "prefer-object-has-own": "off", // 3
  "unicorn/prefer-structured-clone": "off", // 3
  "react-hooks/rules-of-hooks": "off", // 3
  "no-useless-assignment": "off", // 3
  "import/no-namespace": "off", // 3
  "prefer-arrow-callback": "off", // 2
  "unicorn/no-useless-spread": "off", // 2
  "unicorn/prefer-number-properties": "off", // 2
  "vitest/require-mock-type-parameters": "off", // 2
  "landmines/no-elapsed-time-bound": "off", // 2
  "landmines/no-github-scripts": "off", // 1
  "landmines/no-prefix-cluster": "off", // 1
  "landmines/no-unsignaled-poll": "off", // 1
  "@nkzw/no-instanceof": "off", // 1
  "unicorn/no-useless-promise-resolve-reject": "off", // 1
  "unicorn/prefer-set-has": "off", // 1
  "unicorn/prefer-string-starts-ends-with": "off", // 1
  "unicorn/prefer-native-coercion-functions": "off", // 1
  "typescript/return-await": "off", // 1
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
      files: ["*/tests/**", "*/claude-tests/**"],
      rules: relaxedInTests,
    },
  ],
});
