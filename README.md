# rslint: an unrelated file outside `files`/`ignores` silently suppresses all rule diagnostics

## Versions

- `@rslint/core`: reproduces on both 0.6.3 and 0.6.4 (latest at time of writing)
- `eslint-plugin-unicorn`: 68.0.0
- Node: v26.3.0
- OS: Linux (Ubuntu 24.04, kernel 6.17)

## Setup

```
rslint-repro/
├── package.json
├── rslint.config.js
├── src/
│   └── clean.ts            # valid TS, contains one `null` literal
└── unrelated-fixtures/
    └── broken.js           # deliberately invalid syntax, unrelated to src/
```

`rslint.config.js`:

```js
import { defineConfig } from '@rslint/core';
import unicorn from 'eslint-plugin-unicorn';

export default defineConfig([
  {
    files: ['src/**/*.ts'],
    ignores: ['unrelated-fixtures/**'],
    plugins: { 'unicorn-js': unicorn },
    rules: {
      'unicorn-js/no-null': 'error',
    },
  },
]);
```

`src/clean.ts`:

```ts
export function example(): unknown {
  return null; // should trigger unicorn-js/no-null
}
```

`unrelated-fixtures/broken.js` is real-world test fixture data copied verbatim from
microsoft/vscode
(`src/vs/platform/files/test/node/fixtures/service/deep/employee.js`) — deliberately
invalid syntax used as raw test input elsewhere in that project, never meant to be
parsed as a program.

## Steps to reproduce

```
pnpm install
pnpm exec rslint --config rslint.config.js
```

## Actual output

```
  TypeScript(TS1109)  — [error] Expression expected.
  ╭─┴──────────( unrelated-fixtures/broken.js:23:6 )─────
  │ 22 │  })();
  │ 23 │  ();
  │ 24 │  Employee(name, basepay);
  ╰────────────────────────────────
```

Exit code 1. No `unicorn-js/no-null` diagnostic for `src/clean.ts` is ever printed,
and no summary line ("Found N errors...") appears at all.

## Expected output

The `unicorn-js/no-null` violation in `src/clean.ts` should be reported, exactly as it
is when `unrelated-fixtures/` is removed (control case, run from the same directory
with `unrelated-fixtures/` deleted):

```
  unicorn-js/no-null  — [error] Use `undefined` instead of `null`.
  ╭─┴──────────( src/clean.ts:2:10 )─────
  │ 1 │  export function example(): unknown {
  │ 2 │    return null; // should trigger unicorn-js/no-null
  │ 3 │  }
  ╰────────────────────────────────

Found 1 error and 0 warnings (linted 2 files with 1 rule in 807ms using 8 threads)
```

## What's going wrong (two compounding bugs)

1. **File discovery ignores `files`/`ignores`/`globalIgnores` entirely, and
   passing explicit file/dir positional args doesn't restrict it either.**
   `unrelated-fixtures/broken.js` is a `.js` file, outside the
   `files: ['src/**/*.ts']` glob, and additionally excluded via
   `ignores: ['unrelated-fixtures/**']`. Neither exclusion has any effect.
   Also tried (all ineffective, not included in this minimal repro but easily
   reproduced): `globalIgnores([...])` with both glob and exact literal
   patterns, `ignores` on the same entry that mounts the plugin, a legacy-style
   `.rslintignore` file, passing the target directory as an explicit CLI
   positional arg, and `languageOptions.parserOptions.project` pointed at an
   explicit tsconfig.

   Traced this to `dist/cli.js` in the published package (v0.6.3 and 0.6.4):
   `isGlobalIgnoreEntry` / `getGlobalIgnores` / `filterConfigsByParentIgnores`
   (around line 926-985) only use `ignores`/`globalIgnores` to decide whether a
   *nested rslint.config.js in a subdirectory* should be skipped in favor of a
   parent config — i.e. these options are exclusively for multi-config-file
   resolution across a workspace, not for excluding source files from the lint
   run. The actual file walk that feeds the native binary (`runEngine` /
   `binPath`, called with just `cwd` and `goArgs` built from CLI flags — see
   the `run()` function at the bottom of `dist/cli.js`) never receives any of
   the JS config's `files`/`ignores` patterns at all. `files` only reaches the
   JS-plugin-worker side, to decide which already-parsed files get community
   plugin rules applied to them — it has no effect on which files get parsed
   in the first place.

2. **One unparseable file silently zeroes out all rule diagnostics for the
   entire run**, rather than being reported as a per-file error alongside the
   rest of the (successfully parsed, rule-checked) files. The TS1109 syntax
   error is reported, but the run never proceeds to emit the
   `unicorn-js/no-null` diagnostic for `src/clean.ts`, and never prints the
   usual `Found N errors...` summary line — suggesting the whole
   lint/rule-application phase silently aborts rather than degrading
   gracefully.

## Real-world impact

This was found while building a linter benchmark that runs the same small
`eslint-plugin-unicorn`/`eslint-plugin-promise` rule set through eslint, oxlint, and
rslint against microsoft/vscode's `src/` tree. vscode's `src/` contains a handful of
`.js` files used purely as raw test fixtures for unrelated tests (deliberately
invalid syntax, e.g.
`src/vs/platform/files/test/node/fixtures/service/deep/employee.js`, the source for
this repro's `broken.js`), and `vscode/extensions/` (way outside the `vscode/src/**/*.ts`
glob we scoped rslint to) contains further files that trigger the same failure mode.
Because of bug #1, none of this can be excluded via config — the only workaround
found was physically deleting the offending files/directories from the checkout,
which isn't practical for a benchmark meant to run against an unmodified upstream
checkout.
