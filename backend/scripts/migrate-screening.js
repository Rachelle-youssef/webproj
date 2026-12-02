// Add only screening result/time columns. Never reset accounts or donation history.
'use strict';
require('dotenv').config({ quiet: true });
const mysql = require('mysql2/promise');
const { schemaColumns } = require('./schema-tables');
async function main() {
  const name =
    (process.env.DB_NAME || 'lifelink') +
    (process.argv.includes('--test') ? '_test' : '');
  if (!/^[A-Za-z0-9_]{1,64}$/.test(name)) throw new Error('Invalid DB_NAME.');
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_ROOT_USER || 'root',
    password: process.env.DB_ROOT_PASSWORD || '',
    database: name
  });
  try {
    const [columns] = await conn.execute(
      "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'blood_donations'",
      [name]
    );
    if (!columns.length)
      throw new Error('blood_donations is missing. Use db:setup for a fresh database.');
    const names = ['screening_status', 'screening_at'];
    const definitions = schemaColumns('blood_donations', names);
    const additions = definitions.filter(
      (definition, i) => !columns.some((c) => c.COLUMN_NAME === names[i])
    );
    if (additions.length)
      await conn.query(
        'ALTER TABLE blood_donations ' +
          additions.map((definition) => 'ADD COLUMN ' + definition).join(', ')
      );
    console.log(
      additions.length
        ? 'Screening upgrade applied. Existing accounts, donations and stock preserved.'
        : 'Screening upgrade already applied.'
    );
  } finally {
    await conn.end();
  }
}
main().catch((error) => {
  console.error('Screening upgrade failed:', error.message);
  process.exitCode = 1;
});
