// Checks or resets an admin's password without ever printing a hash.
//
//   node scripts/admin-password.js check  [email]   account facts; if a password is piped
//                                                   on stdin, also says whether it matches
//   node scripts/admin-password.js reset  [email]   sets a new random password, ends that
//                                                   admin's sessions, and writes ONLY the
//                                                   new password to stdout (redirect it to
//                                                   a private file); all messages go to stderr
//
// The email defaults to ADMIN_EMAIL. Existing data is never deleted.
'use strict';

require('../src/shared/checkNode');
require('dotenv').config({
  quiet: true
});
const crypto = require('node:crypto');
const db = require('../src/DAL/db');
const usersDAL = require('../src/DAL/users.dal');
const auditDAL = require('../src/DAL/audit.dal');
const { hashPassword, verifyPassword } = require('../src/BLL/password');
const { AuditEntryDTO } = require('../src/DTO/audit.dto');

const PHC = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$[A-Za-z0-9+/]+\$[A-Za-z0-9+/]+$/;
const say = (line) => process.stderr.write(`${line}\n`);

function randomPassword(length = 24) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  let out = '';
  for (let i = 0; i < length; i++) out += chars[crypto.randomInt(chars.length)];
  return out;
}

async function readStdin() {
  if (process.stdin.isTTY) return null;
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  const text = Buffer.concat(chunks).toString('utf8').replace(/\r?\n$/, '');
  return text === '' ? null : text;
}

async function check(email) {
  const account = await usersDAL.findCredentialsByEmail(email);
  if (!account) {
    say(`No account with email ${email}.`);
    const others = await db.query(
      `SELECT u.id, u.email FROM users u JOIN roles r ON r.id = u.role_id WHERE r.name = 'admin'`
    );
    say(`Admin accounts in the database: ${others.map((u) => `${u.id}:${u.email}`).join(', ') || 'none'}`);
    return false;
  }
  const format = PHC.exec(account.password_hash || '');
  say(`Account ${account.id}: role=${account.role}, active=${account.is_active}, session_version=${account.session_version}`);
  say(`Password hash: ${format ? `valid Argon2id (m=${format[1]}, t=${format[2]}, p=${format[3]})` : 'NOT a valid Argon2id hash'}`);
  const [failed] = await db.query(
    `SELECT SUM(user_id = ?) AS wrong_password, SUM(user_id IS NULL) AS unknown_email
     FROM audit_logs WHERE action = 'auth.login_failed'`,
    [account.id]
  );
  const [ok] = await db.query(
    `SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'auth.login' AND user_id = ?`,
    [account.id]
  );
  say(`Failed sign-ins: ${failed.wrong_password || 0} with a wrong password for this account, ${failed.unknown_email || 0} with an unknown email`);
  say(`Successful sign-ins for this account: ${ok.n}`);
  const candidate = await readStdin();
  if (candidate !== null) {
    const matches = await verifyPassword(candidate, account.password_hash);
    say(`Piped password matches the stored hash: ${matches ? 'YES' : 'NO'}`);
    return matches;
  }
  return Boolean(format);
}

async function reset(email) {
  const account = await usersDAL.findCredentialsByEmail(email);
  if (!account) throw new Error(`No account with email ${email}.`);
  if (account.role !== 'admin') throw new Error(`${email} is not an admin account.`);
  const password = randomPassword();
  const hash = await hashPassword(password);
  if (!(await verifyPassword(password, hash))) throw new Error('Hash self-check failed; nothing changed.');
  await usersDAL.updatePassword(account.id, hash);
  await auditDAL.record(
    new AuditEntryDTO({
      userId: account.id,
      action: 'auth.password_reset',
      entity: 'user',
      entityId: account.id
    })
  );
  const stored = await usersDAL.findCredentialsByEmail(email);
  if (!(await verifyPassword(password, stored.password_hash))) throw new Error('Stored hash does not verify.');
  process.stdout.write(`${password}\n`);
  say(`Password for account ${account.id} (${email}) reset and verified against the database. Old sessions ended.`);
  return true;
}

const [mode, emailArg] = process.argv.slice(2);
const email = (emailArg || process.env.ADMIN_EMAIL || '').trim().toLowerCase();
const run = { check, reset }[mode];
if (!run || !email) {
  say('Usage: node scripts/admin-password.js check|reset [email]');
  process.exit(2);
}
run(email)
  .then((ok) => {
    process.exitCode = ok ? 0 : 1;
  })
  .catch((err) => {
    say(`Failed: ${err.message}`);
    process.exitCode = 1;
  })
  .finally(() => db.close());
