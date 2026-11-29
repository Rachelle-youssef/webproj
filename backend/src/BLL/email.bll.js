// Builds email content and runs the durable outbox. HTTP stays in PL; SQL/SMTP stay in DAL.
'use strict';
const crypto = require('node:crypto');
const mailDAL = require('../DAL/email.dal');
const transportDAL = require('../DAL/emailTransport.dal');
const { hashPassword } = require('./password');
const { AuditEntryDTO } = require('../DTO/audit.dto');
const config = require('../config/email');
const { ValidationError, ServiceUnavailableError } = require('../shared/errors');
const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');
const escapeHtml = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (char) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]
  );

function content(subject, text, url, action) {
  return {
    subject,
    text_body: `${text}\n\n${action}: ${url}\n\nLifeLink`,
    html_body: `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head><body style="font-family:Arial,sans-serif;background:#f8f6f0;color:#252c28;padding:24px"><main style="max-width:560px;margin:auto;background:#fffdf8;padding:28px;border-radius:12px"><h1 style="color:#8b1019;font-size:26px">LifeLink</h1><h2 style="font-size:20px">${escapeHtml(subject)}</h2><p style="line-height:1.7;white-space:pre-line">${escapeHtml(text)}</p><p><a style="display:inline-block;background:#8b1019;color:white;padding:13px 18px;border-radius:6px;text-decoration:none" href="${escapeHtml(url)}">${escapeHtml(action)}</a></p><p style="font-size:12px;color:#636b62">If the button does not open, copy this address into your browser:<br>${escapeHtml(url)}</p></main></body></html>`
  };
}
async function preferences(user) {
  const row = await mailDAL.preferences(user.id);
  return {
    ...row,
    verified: Boolean(row.verified_at),
    delivery_mode: config.mode,
    urgent_available: user.role === 'donor'
  };
}
async function updatePreferences(user, input, ip) {
  if (input.urgent_alerts && user.role !== 'donor')
    throw new ValidationError('Urgent donor alerts are available to donor accounts.');
  await mailDAL.updatePreferences(
    user.id,
    input,
    new AuditEntryDTO({
      userId: user.id,
      action: 'email.preferences_updated',
      entity: 'user',
      entityId: user.id,
      ip
    })
  );
  return preferences(user);
}
async function issue(user, purpose) {
  const token = crypto.randomBytes(32).toString('base64url');
  const hash = hashToken(token);
  const verify = purpose === 'verify';
  const url = `${config.appUrl}/#/${verify ? 'verify-email' : 'reset-password'}?token=${token}`;
  const message = verify
    ? content(
        'Verify your email address',
        `Confirm that this email address belongs to your LifeLink account. This link expires in 24 hours.\n\nIf you did not create an account or request this email, ignore it.`,
        url,
        'Verify email'
      )
    : content(
        'Reset your LifeLink password',
        'A password reset was requested for your LifeLink account. This single-use link expires in 30 minutes.\n\nIf you did not request this, ignore the email. Your password will stay the same.',
        url,
        'Choose a new password'
      );
  return mailDAL.issueToken(user.id, purpose, hash, verify ? 86400 : 1800, {
    ...message,
    user_id: user.id,
    kind: purpose,
    token_hash: hash,
    recipient: user.email
  });
}
async function requestVerification(userId) {
  if (config.mode === 'off')
    throw new ServiceUnavailableError('Email delivery is currently disabled.');
  const user = await mailDAL.findUser(userId);
  let queued = false;
  if (user?.is_active && !user.verified_at) queued = await issue(user, 'verify');
  return {
    message: user?.verified_at
      ? 'Your email is already verified.'
      : queued
        ? 'A verification email has been queued.'
        : 'A verification email was requested recently. Please wait one minute before requesting another.'
  };
}
async function forgotPassword(email) {
  const started = Date.now();
  // Same reply for unknown, disabled, throttled and valid accounts. No reset token leaves this function.
  try {
    const user = await mailDAL.findUser(email);
    if (config.mode !== 'off' && user?.is_active) await issue(user, 'reset');
  } catch {
    console.error('A password-reset email could not be queued.');
  }
  // Avoid the obvious fast response for an unknown address. SMTP runs later.
  await new Promise((resolve) =>
    setTimeout(resolve, Math.max(0, 250 - (Date.now() - started)))
  );
  return {
    message:
      'If an active account uses that address, a reset email will be sent. Please allow a minute before trying again.'
  };
}
async function verifyEmail(input, ip) {
  return mailDAL.verifyEmail(
    hashToken(input.token),
    new AuditEntryDTO({ action: 'email.verified', entity: 'user', ip })
  );
}
async function resetPassword(input, ip) {
  const passwordHash = await hashPassword(input.new_password);
  await mailDAL.resetPassword(
    hashToken(input.token),
    passwordHash,
    new AuditEntryDTO({ action: 'auth.password_reset', entity: 'user', ip })
  );
  return { message: 'Password reset. Sign in with your new password.' };
}

async function queueNotifications() {
  const titles = {
    sos: 'Urgent donor alert',
    invite: 'Donation invitation update',
    request: 'Request update',
    response: 'Donation response',
    donation: 'Blood donation update',
    medicine: 'Medicine update',
    thanks: 'Blood donation completed',
    account: 'Account update'
  };
  for (const row of await mailDAL.notificationCandidates()) {
    const message = content(
      titles[row.type] || 'LifeLink update',
      row.message + '\n\nYou can change email preferences in My Account.',
      `${config.appUrl}/#/notifications`,
      'Open LifeLink inbox'
    );
    await mailDAL.insertJob({
      ...message,
      user_id: row.user_id,
      notification_id: row.id,
      kind: 'notification',
      recipient: row.email
    });
  }
}
let active = null;
function processPending() {
  if (active) return active;
  if (config.mode === 'off') return Promise.resolve();
  active = (async () => {
    await mailDAL.cleanExpired();
    await queueNotifications();
    for (let index = 0; index < 10; index++) {
      const job = await mailDAL.claim();
      if (!job) break;
      try {
        if (!(await mailDAL.canDeliver(job))) {
          await mailDAL.finish(job, 'cancelled');
          continue;
        }
        const result = await transportDAL.send(job);
        await mailDAL.finish(job, result);
      } catch (error) {
        // A mail outage must not undo a donation or request that already committed.
        await mailDAL.failed(job, error.code || error.message || 'DELIVERY_FAILED');
        console.error(
          `Email job ${job.id} failed (${error.code || 'DELIVERY_FAILED'}); retry recorded.`
        );
      }
    }
  })().finally(() => {
    active = null;
  });
  return active;
}
function startWorker() {
  const run = () =>
    processPending().catch(() =>
      console.error('Email outbox could not be processed. Check database setup.')
    );
  const timer = setInterval(run, 5000);
  timer.unref();
  run();
  return async () => {
    clearInterval(timer);
    if (active) await active;
    transportDAL.close();
  };
}
module.exports = {
  preferences,
  updatePreferences,
  requestVerification,
  forgotPassword,
  verifyEmail,
  resetPassword,
  processPending,
  startWorker,
  checkSetup: mailDAL.checkSetup,
  checkTransport: transportDAL.verify,
  status: mailDAL.status,
  retryFailed: mailDAL.retryFailed
};
