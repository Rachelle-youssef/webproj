// Migrations reuse the table definitions in the single database/schema.sql file.
'use strict';
const fs = require('node:fs');
const path = require('node:path');

function schemaTables(names) {
  const schema = fs.readFileSync(path.join(__dirname, '../database/schema.sql'), 'utf8');
  return names
    .map((name) => {
      if (!/^[a-z_]+$/.test(name)) throw new Error('Invalid schema table name.');
      const statement = schema.match(
        new RegExp(
          `CREATE TABLE(?: IF NOT EXISTS)? ${name} \\([\\s\\S]*?\\)\\s+ENGINE\\s*=\\s*InnoDB;`,
          'i'
        )
      );
      if (!statement) throw new Error(`Missing table definition: ${name}.`);
      return statement[0].replace(
        /^CREATE TABLE(?: IF NOT EXISTS)?/i,
        'CREATE TABLE IF NOT EXISTS'
      );
    })
    .join('\n\n');
}
function schemaColumns(table, names) {
  const lines = schemaTables([table])
    .split('\n')
    .map((line) => line.trim());
  return names.map((name) => {
    if (!/^[a-z_]+$/.test(name)) throw new Error('Invalid schema column name.');
    const line = lines.find((line) => line.startsWith(name + ' '));
    if (!line) throw new Error(`Missing schema column: ${table}.${name}`);
    return line.replace(/,\s*$/, '');
  });
}
module.exports = { schemaTables, schemaColumns };
