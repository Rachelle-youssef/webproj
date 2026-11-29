'use strict';
const db = require('./db');
const audit = require('./audit.dal');
const { ValidationError } = require('../shared/errors');
const invalidLink = () =>
  new ValidationError('This link is invalid or expired. Request a new email.');

async function checkSetup() {
  await db.query('SELECT id FROM email_outbox LIMIT 1');
}
async function preferences(userId) {
  await db.query('INSERT IGNORE INTO email_preferences (user_id) VALUES (?)', [userId]);
  const [row] = await db.query(
    'SELECT verified_at, notifications, urgent_alerts FROM email_preferences WHERE user_id = ?',
    [userId]
  );
  return row;
}
async function updatePreferences(userId, input, entry) {
  return db.transaction(async (conn) => {
    await db.query(
      'INSERT IGNORE INTO email_preferences (user_id) VALUES (?)',
      [userId],
      conn
    );
    const [old] = await db.query(
      'SELECT * FROM email_preferences WHERE user_id = ? FOR UPDATE',
      [userId],
      conn
    );
    if ((input.notifications || input.urgent_alerts) && !old.verified_at)
      throw new ValidationError('Verify your email before enabling email notifications.');
    const [{ latest }] = await db.query(
      'SELECT COALESCE(MAX(id), 0) AS latest FROM notifications WHERE user_id = ?',
      [userId],
      conn
    );
    await db.query(
      `UPDATE email_preferences SET notifications = ?, urgent_alerts = ?,
      notifications_since_id = ?, urgent_since_id = ? WHERE user_id = ?`,
      [
        input.notifications,
        input.urgent_alerts,
        input.notifications && !old.notifications ? latest : old.notifications_since_id,
        input.urgent_alerts && !old.urgent_alerts ? latest : old.urgent_since_id,
        userId
      ],
      conn
    );
    await audit.record(entry, conn);
    return {
      verified_at: old.verified_at,
      notifications: input.notifications,
      urgent_alerts: input.urgent_alerts
    };
  });
}
async function findUser(idOrEmail) {
  const [row] = await db.query(
    `SELECT u.id, u.email, u.full_name, u.session_version, u.is_active,
    p.verified_at FROM users u LEFT JOIN email_preferences p ON p.user_id = u.id
    WHERE ${typeof idOrEmail === 'number' ? 'u.id' : 'u.email'} = ?`,
    [idOrEmail]
  );
  return row || null;
}
async function insertJob(job, conn) {
  const result = await db.query(
    `INSERT IGNORE INTO email_outbox
    (user_id, notification_id, token_hash, kind, recipient, subject, text_body, html_body)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      job.user_id,
      job.notification_id ?? null,
      job.token_hash ?? null,
      job.kind,
      job.recipient,
      job.subject,
      job.text_body,
      job.html_body
    ],
    conn
  );
  return result.insertId;
}
async function issueToken(userId, purpose, hash, lifetime, job) {
  return db.transaction(async (conn) => {
    const [user] = await db.query(
      'SELECT is_active, session_version FROM users WHERE id = ? FOR UPDATE',
      [userId],
      conn
    );
    if (!user?.is_active) return false;
    const [recent] = await db.query(
      `SELECT token_hash FROM email_tokens WHERE user_id = ? AND purpose = ?
      AND created_at > DATE_SUB(UTC_TIMESTAMP(), INTERVAL 60 SECOND)`,
      [userId, purpose],
      conn
    );
    if (recent) return false;
    await db.query(
      'DELETE FROM email_tokens WHERE user_id = ? AND purpose = ?',
      [userId, purpose],
      conn
    );
    await db.query(
      "UPDATE email_outbox SET status = 'cancelled', text_body = '', html_body = '', token_hash = NULL WHERE user_id = ? AND kind = ? AND status IN ('pending','failed')",
      [userId, purpose],
      conn
    );
    await db.query(
      `INSERT INTO email_tokens (token_hash, user_id, purpose, session_version, expires_at)
      VALUES (?, ?, ?, ?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL ? SECOND))`,
      [hash, userId, purpose, user.session_version, lifetime],
      conn
    );
    await insertJob(job, conn);
    return true;
  });
}
async function verifyEmail(hash, entry) {
  return db.transaction(async (conn) => {
    const [token] = await db.query(
      `SELECT t.user_id FROM email_tokens t JOIN users u ON u.id = t.user_id
      WHERE token_hash = ? AND purpose = 'verify' AND expires_at > UTC_TIMESTAMP() AND u.is_active = TRUE FOR UPDATE`,
      [hash],
      conn
    );
    if (!token) throw invalidLink();
    await db.query(
      `INSERT INTO email_preferences (user_id, verified_at) VALUES (?, UTC_TIMESTAMP())
      ON DUPLICATE KEY UPDATE verified_at = COALESCE(verified_at, UTC_TIMESTAMP())`,
      [token.user_id],
      conn
    );
    await db.query(
      "DELETE FROM email_tokens WHERE user_id = ? AND purpose = 'verify'",
      [token.user_id],
      conn
    );
    await audit.record(
      { ...entry, userId: token.user_id, entityId: token.user_id },
      conn
    );
    return { verified: true };
  });
}
async function resetPassword(hash, passwordHash, entry) {
  return db.transaction(async (conn) => {
    const [token] = await db.query(
      `SELECT t.user_id FROM email_tokens t JOIN users u ON u.id = t.user_id
      WHERE token_hash = ? AND purpose = 'reset' AND expires_at > UTC_TIMESTAMP()
      AND t.session_version = u.session_version AND u.is_active = TRUE FOR UPDATE`,
      [hash],
      conn
    );
    if (!token) throw invalidLink();
    await db.query(
      'UPDATE users SET password_hash = ?, session_version = session_version + 1 WHERE id = ?',
      [passwordHash, token.user_id],
      conn
    );
    await db.query('DELETE FROM sessions WHERE user_id = ?', [token.user_id], conn);
    await db.query(
      "DELETE FROM email_tokens WHERE user_id = ? AND purpose = 'reset'",
      [token.user_id],
      conn
    );
    await audit.record(
      { ...entry, userId: token.user_id, entityId: token.user_id },
      conn
    );
  });
}

// This separate connection sees only committed notifications, including those
// produced by bulk donor alerts. No email can escape a rolled-back donation.
async function notificationCandidates() {
  return db.query(`SELECT n.id, n.user_id, n.type, n.message, u.email FROM notifications n
    JOIN users u ON u.id = n.user_id JOIN email_preferences p ON p.user_id = u.id
    LEFT JOIN email_outbox e ON e.notification_id = n.id
    WHERE e.id IS NULL AND u.is_active = TRUE AND p.verified_at IS NOT NULL AND (
      (n.type = 'sos' AND p.urgent_alerts = TRUE AND n.id > p.urgent_since_id) OR
      (n.type IN ('request','invite','response','donation','medicine','account','thanks') AND p.notifications = TRUE AND n.id > p.notifications_since_id)
    ) ORDER BY n.id LIMIT 100`);
}
async function claim() {
  return db.transaction(async (conn) => {
    await db.query(
      `UPDATE email_outbox SET status = IF(attempts >= 5, 'failed', 'pending'), locked_at = NULL
      WHERE status = 'processing' AND locked_at < DATE_SUB(UTC_TIMESTAMP(), INTERVAL 10 MINUTE)`,
      [],
      conn
    );
    const [job] = await db.query(
      `SELECT * FROM email_outbox WHERE status = 'pending'
      AND next_attempt_at <= UTC_TIMESTAMP() AND attempts < 5 ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED`,
      [],
      conn
    );
    if (!job) return null;
    await db.query(
      "UPDATE email_outbox SET status = 'processing', attempts = attempts + 1, locked_at = UTC_TIMESTAMP() WHERE id = ?",
      [job.id],
      conn
    );
    return { ...job, attempts: job.attempts + 1 };
  });
}
async function canDeliver(job) {
  if (job.kind === 'notification') {
    const [row] = await db.query(
      `SELECT n.id FROM notifications n JOIN users u ON u.id = n.user_id
      JOIN email_preferences p ON p.user_id = u.id WHERE n.id = ? AND u.is_active = TRUE AND p.verified_at IS NOT NULL
      AND ((n.type = 'sos' AND p.urgent_alerts = TRUE AND n.id > p.urgent_since_id) OR
      (n.type <> 'sos' AND p.notifications = TRUE AND n.id > p.notifications_since_id))`,
      [job.notification_id]
    );
    return Boolean(row);
  }
  const [row] = await db.query(
    `SELECT t.token_hash FROM email_tokens t JOIN users u ON u.id = t.user_id
    WHERE t.token_hash = ? AND t.purpose = ? AND t.expires_at > UTC_TIMESTAMP() AND u.is_active = TRUE
    AND (t.purpose = 'verify' OR t.session_version = u.session_version)`,
    [job.token_hash, job.kind]
  );
  return Boolean(row);
}
async function finish(job, status) {
  await db.query(
    'UPDATE email_outbox SET status = ?, completed_at = UTC_TIMESTAMP(), locked_at = NULL, last_error = NULL WHERE id = ?',
    [status, job.id]
  );
  if (job.kind !== 'notification') {
    await db.query(
      "UPDATE email_outbox SET text_body = '', html_body = '', token_hash = NULL WHERE id = ?",
      [job.id]
    );
  }
}
async function cleanExpired() {
  await db.query('DELETE FROM email_tokens WHERE expires_at <= UTC_TIMESTAMP()');
  await db.query(`UPDATE email_outbox e LEFT JOIN email_tokens t ON t.token_hash = e.token_hash
    SET e.status = 'cancelled', e.text_body = '', e.html_body = '', e.token_hash = NULL
    WHERE e.kind IN ('verify','reset') AND e.status IN ('pending','failed') AND t.token_hash IS NULL`);
}
async function failed(job, code) {
  const delay = Math.min(3600, 60 * 2 ** (job.attempts - 1));
  await db.query(
    `UPDATE email_outbox SET status = ?, locked_at = NULL, last_error = ?,
    next_attempt_at = DATE_ADD(UTC_TIMESTAMP(), INTERVAL ? SECOND) WHERE id = ?`,
    [job.attempts >= 5 ? 'failed' : 'pending', String(code).slice(0, 200), delay, job.id]
  );
}
async function status() {
  return db.query('SELECT status, COUNT(*) AS count FROM email_outbox GROUP BY status');
}
async function retryFailed() {
  await db.query(
    "UPDATE email_outbox SET status = 'pending', attempts = 0, next_attempt_at = UTC_TIMESTAMP(), last_error = NULL WHERE status = 'failed'"
  );
}
module.exports = {
  checkSetup,
  preferences,
  updatePreferences,
  findUser,
  insertJob,
  issueToken,
  verifyEmail,
  resetPassword,
  notificationCandidates,
  claim,
  canDeliver,
  finish,
  failed,
  status,
  retryFailed,
  cleanExpired
};
