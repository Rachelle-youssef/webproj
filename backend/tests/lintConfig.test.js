// Exercise the real ESLint CLI: browser code must not inherit server/test globals.
'use strict';
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '../..');
const cli = path.join(
  path.dirname(require.resolve('eslint/package.json')),
  'bin/eslint.js'
);

test.each([
  ['frontend/Scripts/probe.js', 'console.log(window.location.href, document.title);', []],
  [
    'frontend/Scripts/probe.js',
    'console.log(require("node:fs"), process.cwd());',
    ['require', 'process']
  ],
  ['frontend/Scripts/probe.js', 'test("browser", () => {});', ['test']],
  ['backend/src/probe.js', 'console.log(require("node:fs"), process.cwd());', []],
  ['backend/src/probe.js', 'test("server", () => {});', ['test']],
  [
    'backend/tests/probe.test.js',
    'test("test", () => expect(process.version).toBeDefined());',
    []
  ],
  [
    'backend/scripts/landing.js',
    'console.log(require("node:fs"), process.cwd());',
    ['require', 'process']
  ]
])('%s isolates globals for %s', (filePath, source, expected) => {
  const result = spawnSync(
    process.execPath,
    [
      cli,
      '--config',
      'backend/eslint.config.js',
      '--stdin',
      '--stdin-filename',
      filePath,
      '--format',
      'json'
    ],
    {
      cwd: root,
      input: source,
      encoding: 'utf8'
    }
  );
  expect(result.error).toBeUndefined();
  expect(result.status).toBe(expected.length ? 1 : 0);
  const [report] = JSON.parse(result.stdout);
  expect(report.messages.map((message) => message.messageId)).toEqual(
    expected.map(() => 'undef')
  );
  for (const name of expected)
    expect(report.messages.some((message) => message.message.includes(`'${name}'`))).toBe(
      true
    );
});

// VS Code can run ESLint from the backend folder instead of the project root.
test.each([root, path.join(root, 'backend')])(
  'the ESLint config recognises Node.js globals from %s',
  (cwd) => {
    const configPath = path.join(root, 'backend/eslint.config.js');
    const result = spawnSync(
      process.execPath,
      [cli, '--config', configPath, configPath, '--format', 'json'],
      { cwd, encoding: 'utf8' }
    );
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(0);
    const [report] = JSON.parse(result.stdout);
    expect(report.messages).toEqual([]);
  }
);