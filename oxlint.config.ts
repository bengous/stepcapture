import { defineConfig } from "oxlint";

export default defineConfig({
  // The default plugins, and `import` for its cycle rule.
  plugins: ["eslint", "typescript", "unicorn", "oxc", "import"],
  ignorePatterns: ["dist/**", "node_modules/**"],
  categories: {
    correctness: "error",
    suspicious: "error",
    pedantic: "error",
  },
  rules: {
    // A budget, not a goal: the most complex function of the runtime. It may go down, never up.
    complexity: ["error", 24],
    "import/no-cycle": "error",
    "typescript/no-explicit-any": "error",
    "typescript/no-non-null-assertion": "error",
    // A function that does nothing says why inside its braces: a failure ignored is one nobody needs to know of.
    "no-empty-function": "error",
    // The entry points wire every subject together; their imports are their job.
    "import/max-dependencies": "off",
    // `import "../zod.ts"` configures zod before any schema is built.
    "import/no-unassigned-import": "off",

    // The rules that read types run on the runtime only (`lint` in package.json): `tsconfig.json`, the one oxlint
    // finds, does not hold the tests and the tools. Those below are off, each for its reason.
    // `{ readonly ... }` on every parameter, DOM nodes and chrome's types included, says nothing of the code.
    "typescript/prefer-readonly-parameter-types": "off",
    // `node as Element` after a `nodeType` test is how the DOM narrows.
    "typescript/no-unsafe-type-assertion": "off",
    // `void frame.location.href` reads a property for the exception another origin throws.
    "typescript/no-meaningless-void-operator": "off",
    // The DOM's types say never null where a page can make it null (`documentElement`): `=== true` stays.
    "typescript/no-unnecessary-boolean-literal-compare": "off",
    // A listener written `() => port.postMessage(...)`, a `return await`: forms, not defects.
    "typescript/no-confusing-void-expression": "off",
    "typescript/strict-void-return": "off",
    "typescript/return-await": "off",
    "typescript/switch-exhaustiveness-check": [
      "error",
      { considerDefaultExhaustiveForUnions: true },
    ],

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
      // A stub handed to the code under test, a wait whose timeout the next check reads: empty by design.
      rules: {
        "max-lines-per-function": "off",
        "max-lines": "off",
        complexity: "off",
        "no-empty-function": "off",
      },
    },
    {
      // The service worker has no page: a DOM global there type-checks (one `lib` for all of
      // src/) and throws at run time.
      files: ["src/worker/background.ts"],
      rules: { "no-restricted-globals": ["error", "document", "window", "localStorage"] },
    },
  ],
});
