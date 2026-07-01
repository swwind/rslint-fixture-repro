import { defineConfig } from '@rslint/core';
import unicorn from 'eslint-plugin-unicorn';

// Only src/**/*.ts is targeted. unrelated-fixtures/broken.js is a .js file
// outside this glob entirely, and is also excluded via `ignores` for good
// measure -- neither exclusion has any effect on rslint's file discovery.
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
