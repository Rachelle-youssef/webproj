// ESLint configuration (code linting).
// ESLint reads the code WITHOUT running it and reports common mistakes:
// unused variables, names that were never declared, unreachable code, duplicate keys...
//
// Run it from the backend folder with:  npm run lint
// It checks the back end (Node.js) and the front end (browser) JavaScript.
'use strict';

const js = require('@eslint/js');
const globals = require('globals');
const path = require('node:path');
// Resolve file patterns from the project folder in both VS Code and the terminal.
const projectRoot = path.resolve(__dirname, '..');

module.exports = [
  // 1. Folders ESLint must skip
  {
    ignores: ['**/node_modules/', '**/coverage/', '**/Assets/']
  },

  // 2. ESLint's built-in "recommended" rules: the most common JavaScript mistakes
  js.configs.recommended,

  // 3. Our extra rules for good coding practice (all JavaScript files)
  {
    rules: {
      'no-unused-vars': 'error', // a variable, parameter or import that is never used
      'no-undef': 'error', // a name that was never declared (usually a typo)
      eqeqeq: ['error', 'always', { null: 'ignore' }], // === instead of ==  (x == null is allowed)
      'no-var': 'error', // let / const instead of var
      'prefer-const': 'error' // const when a variable is never reassigned
    }
  },

  // 4. Back end: Node.js files that use require() (CommonJS)
  {
    basePath: projectRoot,
    files: ['backend/**/*.js'],
    ignores: ['backend/scripts/heroScene.js', 'backend/scripts/landing.js'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'commonjs',
      globals: {
        ...globals.node // process, __dirname, require...
      }
    }
  },

  // Jest globals belong only to test files, not production code.
  {
    basePath: projectRoot,
    files: ['backend/tests/**/*.js'],
    languageOptions: { globals: globals.jest }
  },

  // 5. Front end: browser files that use import / export (ES modules)
  {
    basePath: projectRoot,
    files: [
      'frontend/Scripts/**/*.js',
      // older browser-script copies kept in backend/scripts
      'backend/scripts/heroScene.js',
      'backend/scripts/landing.js'
    ],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: {
        ...globals.browser // window, document, fetch...
      }
    }
  }
];
