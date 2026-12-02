'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

test('the frontend compatibility explorer matches every donor/recipient pair in the SQL schema', () => {
  const root = path.join(__dirname, '..', '..');
  const source = fs.readFileSync(
    path.join(root, 'frontend', 'Scripts', 'ui', 'bloodBag.js'),
    'utf8'
  );
  // Import the browser module in a separate Node process; no DOM is needed.
  const url = 'data:text/javascript;base64,' + Buffer.from(source).toString('base64');
  const output = execFileSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `const m = await import(${JSON.stringify(url)}); process.stdout.write(JSON.stringify(m.CAN_GIVE_TO));`
    ],
    { encoding: 'utf8' }
  );
  const frontend = Object.entries(JSON.parse(output))
    .flatMap(([donor, recipients]) =>
      recipients.map((recipient) => `${donor}->${recipient}`)
    )
    .sort();
  const sql = fs.readFileSync(
    path.join(root, 'backend', 'database', 'schema.sql'),
    'utf8'
  );
  const block = sql.split('INSERT INTO blood_compatibility')[1].split(';')[0];
  const schema = [...block.matchAll(/\('([ABO+-]+)', '([ABO+-]+)'\)/g)]
    .map((match) => `${match[1]}->${match[2]}`)
    .sort();
  expect(schema).toHaveLength(27);
  expect(frontend).toEqual(schema);
});
