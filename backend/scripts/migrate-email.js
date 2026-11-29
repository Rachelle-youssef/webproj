'use strict';
require('dotenv').config({ quiet: true });
const { schemaTables } = require('./schema-tables');
const mysql = require('mysql2/promise');
(async () => {
  const database =
    (process.env.DB_NAME || 'lifelink') +
    (process.argv.includes('--test') ? '_test' : '');
  if (!/^[A-Za-z0-9_]{1,64}$/.test(database)) throw new Error('Invalid DB_NAME.');
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_ROOT_USER || 'root',
    password: process.env.DB_ROOT_PASSWORD || '',
    database,
    multipleStatements: true
  });
  try {
    await conn.query(schemaTables(['email_preferences', 'email_tokens', 'email_outbox']));
    console.log('Email tables are ready. Existing accounts and records were preserved.');
  } finally {
    await conn.end();
  }
})().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
