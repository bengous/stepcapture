import { defineConfig } from "oxlint";

export default defineConfig({
  ignorePatterns: ["dist/**", "node_modules/**"],
  categories: {
    correctness: "error",
    suspicious: "error",
    pedantic: "error",
  },
  rules: {
    // A table of roles or a page of test HTML is long without holding two notions: count the code.
    "max-lines": ["error", { max: 300, skipBlankLines: true, skipComments: true }],

    // Its fix is not behaviour-preserving: parseInt("") is NaN but Number("") is 0, which turns a
    // missing `aria-level` into a heading of level 0.
    "unicorn/prefer-number-coercion": "off",

    // `dataset` is an index signature: `noPropertyAccessFromIndexSignature` refuses the dot access
    // this rule asks for.
    "unicorn/prefer-dom-node-dataset": "off",

    "typescript/ban-ts-comment": [
      "error",
      {
        "ts-check": false,
        "ts-expect-error": "allow-with-description",
        "ts-ignore": true,
        "ts-nocheck": true,
        minimumDescriptionLength: 3,
      },
    ],
  },
  overrides: [
    {
      // A suite or a flow grows with the behaviours it checks, one after another: its length says
      // nothing of its notions.
      files: ["src/**/*.test.ts", "scripts/**/*.test.ts", "e2e/**/*.ts", "bench/**/*.ts"],
      rules: { "max-lines-per-function": "off", "max-lines": "off" },
    },
    {
      // The service worker has no page: a DOM global there type-checks (one `lib` for all of
      // src/) and throws at run time.
      files: ["src/worker/background.ts"],
      rules: { "no-restricted-globals": ["error", "document", "window", "localStorage"] },
    },
  ],
});
