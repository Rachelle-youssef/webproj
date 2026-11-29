'use strict';
process.env.MAIL_MODE = 'preview';
process.env.APP_URL = 'http://localhost:3000';
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const request = require('supertest');
const { createApp } = require('../src/app');
const db = require('../src/DAL/db');
const email = require('../src/BLL/email.bll');
const mailDAL = require('../src/DAL/email.dal');
const delivery = require('../src/DAL/emailTransport.dal');
const notifications = require('../src/DAL/notifications.dal');
const { NotificationDTO } = require('../src/DTO/notification.dto');
const config = require('../src/config/email');
const { cleanDatabase, createUser, signIn, CSRF } = require('./helpers');
const app = createApp();
let user, agent;
beforeEach(async () => {
  await cleanDatabase();
  user = await createUser();
  agent = await signIn(app, user);
});
afterEach(() => jest.restoreAllMocks());
afterAll(async () => {
  delivery.close();
  await db.close();
});

test('a queue outage cannot reject an already-created account', async () => {
  jest.spyOn(mailDAL, 'issueToken').mockRejectedValue(new Error('queue offline'));
  const result = await request(app).post('/api/v1/auth/register').set(CSRF).send({
    full_name: 'Queue Outage',
    email: 'queue-outage@test.lb',
    password: 'QueuePassword123',
    role: 'recipient',
    city: 'Beirut'
  });
  expect(result.status).toBe(201);
  expect(
    await rows('SELECT id FROM users WHERE email = ?', ['queue-outage@test.lb'])
  ).toHaveLength(1);
});
test('forgot-password keeps its generic reply when queuing fails', async () => {
  jest.spyOn(mailDAL, 'issueToken').mockRejectedValue(new Error('queue offline'));
  const result = await request(app)
    .post('/api/v1/auth/forgot-password')
    .set(CSRF)
    .send({ email: user.email });
  expect(result.status).toBe(200);
  expect(result.body.data.message).toContain('If an active account');
});
test('deactivated accounts do not receive pending notification mail', async () => {
  await enable();
  const id = await notice();
  await mailDAL.insertJob({
    user_id: user.id,
    notification_id: id,
    kind: 'notification',
    recipient: user.email,
    subject: 'Queued',
    text_body: 'Queued',
    html_body: 'Queued'
  });
  await rows('UPDATE users SET is_active = FALSE WHERE id = ?', [user.id]);
  const send = fakeSend();
  await email.processPending();
  expect(send).not.toHaveBeenCalled();
  expect(
    (await rows('SELECT status FROM email_outbox WHERE notification_id = ?', [id]))[0]
      .status
  ).toBe('cancelled');
});
test('turning updates off and on cannot revive earlier pending mail', async () => {
  await enable();
  const id = await notice();
  await mailDAL.insertJob({
    user_id: user.id,
    notification_id: id,
    kind: 'notification',
    recipient: user.email,
    subject: 'Queued',
    text_body: 'Queued',
    html_body: 'Queued'
  });
  await agent
    .patch('/api/v1/auth/email-preferences')
    .set(CSRF)
    .send({ notifications: false, urgent_alerts: false });
  await agent
    .patch('/api/v1/auth/email-preferences')
    .set(CSRF)
    .send({ notifications: true, urgent_alerts: false });
  const send = fakeSend();
  await email.processPending();
  expect(send).not.toHaveBeenCalled();
});
test('expired queued links are cancelled and removed from the outbox body', async () => {
  const { job } = await token();
  await rows(
    'UPDATE email_tokens SET expires_at = DATE_SUB(UTC_TIMESTAMP(), INTERVAL 1 SECOND)'
  );
  const send = fakeSend();
  await email.processPending();
  expect(send).not.toHaveBeenCalled();
  expect(
    (await rows('SELECT status, text_body FROM email_outbox WHERE id = ?', [job.id]))[0]
  ).toMatchObject({ status: 'cancelled', text_body: '' });
});
const rows = (sql, params = []) => db.query(sql, params);
async function token(purpose = 'verify', who = agent) {
  const response =
    purpose === 'verify'
      ? await who.post('/api/v1/auth/email-verification').set(CSRF)
      : await request(app)
          .post('/api/v1/auth/forgot-password')
          .set(CSRF)
          .send({ email: user.email });
  expect(response.status).toBe(200);
  const [job] = await rows(
    'SELECT * FROM email_outbox WHERE user_id = ? AND kind = ? ORDER BY id DESC LIMIT 1',
    [user.id, purpose]
  );
  const raw = job.text_body.match(/token=([A-Za-z0-9_-]{43})/)[1];
  expect(JSON.stringify(response.body)).not.toContain(raw);
  return { raw, job };
}
const verify = (raw) =>
  request(app).post('/api/v1/auth/verify-email').set(CSRF).send({ token: raw });
const reset = (raw, password = 'NewPassword67890') =>
  request(app)
    .post('/api/v1/auth/reset-password')
    .set(CSRF)
    .send({ token: raw, new_password: password });
async function enable(urgent = false) {
  await verify((await token()).raw);
  const r = await agent
    .patch('/api/v1/auth/email-preferences')
    .set(CSRF)
    .send({ notifications: true, urgent_alerts: urgent });
  expect(r.status).toBe(200);
}
async function notice(type = 'medicine', message = 'Medicine approved') {
  await notifications.create([
    new NotificationDTO({ userId: user.id, type, message, link: '#/notifications' })
  ]);
  const [row] = await rows(
    'SELECT id FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 1',
    [user.id]
  );
  return row.id;
}
function fakeSend() {
  return jest.spyOn(delivery, 'send').mockResolvedValue('sent');
}

test('new preferences are private, unverified and opted out by default', async () => {
  expect((await request(app).get('/api/v1/auth/email-preferences')).status).toBe(401);
  const r = await agent.get('/api/v1/auth/email-preferences');
  expect(r.body.data).toMatchObject({
    verified: false,
    notifications: false,
    urgent_alerts: false,
    delivery_mode: 'preview'
  });
  expect(JSON.stringify(r.body)).not.toContain('password');
});
test('unverified addresses cannot opt into email', async () => {
  expect(
    (
      await agent
        .patch('/api/v1/auth/email-preferences')
        .set(CSRF)
        .send({ notifications: true, urgent_alerts: false })
    ).status
  ).toBe(400);
});
test('registration succeeds and queues verification without sending SMTP', async () => {
  const r = await request(app).post('/api/v1/auth/register').set(CSRF).send({
    full_name: 'Email Signup',
    email: 'email-signup@test.lb',
    password: 'SignupPassword123',
    role: 'recipient',
    city: 'Beirut'
  });
  expect(r.status).toBe(201);
  const [job] = await rows(
    "SELECT * FROM email_outbox WHERE user_id = ? AND kind = 'verify'",
    [r.body.data.id]
  );
  expect(job.status).toBe('pending');
  expect(job.recipient).toBe('email-signup@test.lb');
});
test('token table contains only a digest and verification is single-use', async () => {
  const { raw } = await token();
  const [stored] = await rows('SELECT * FROM email_tokens WHERE user_id = ?', [user.id]);
  expect(stored.token_hash).toBe(crypto.createHash('sha256').update(raw).digest('hex'));
  expect(stored.token_hash).not.toBe(raw);
  expect((await verify(raw)).status).toBe(200);
  expect((await verify(raw)).status).toBe(400);
  expect((await agent.get('/api/v1/auth/email-preferences')).body.data.verified).toBe(
    true
  );
});
test('two concurrent uses cannot consume one verification link twice', async () => {
  const { raw } = await token();
  const replies = await Promise.all([verify(raw), verify(raw)]);
  expect(replies.map((r) => r.status).sort()).toEqual([200, 400]);
});
test('resend cooldown prevents repeated verification emails', async () => {
  await token();
  await token();
  expect(await rows("SELECT id FROM email_outbox WHERE kind = 'verify'")).toHaveLength(1);
});
test('a later resend replaces the token and cancels the stale queued email', async () => {
  const first = await token();
  await rows(
    'UPDATE email_tokens SET created_at = DATE_SUB(UTC_TIMESTAMP(), INTERVAL 2 MINUTE)'
  );
  const second = await token();
  expect((await verify(first.raw)).status).toBe(400);
  expect((await verify(second.raw)).status).toBe(200);
  expect(
    (
      await rows('SELECT status, text_body FROM email_outbox WHERE id = ?', [
        first.job.id
      ])
    )[0]
  ).toMatchObject({ status: 'cancelled', text_body: '' });
});
test('expired verification and wrong-purpose tokens are refused', async () => {
  const { raw } = await token();
  await rows(
    'UPDATE email_tokens SET expires_at = DATE_SUB(UTC_TIMESTAMP(), INTERVAL 1 SECOND)'
  );
  expect((await verify(raw)).status).toBe(400);
  const resetLink = await token('reset');
  expect((await verify(resetLink.raw)).status).toBe(400);
});
test('verification does not enable notification emails automatically', async () => {
  await verify((await token()).raw);
  expect(
    (await agent.get('/api/v1/auth/email-preferences')).body.data.notifications
  ).toBe(false);
});
test('email settings cannot target another account by sending user_id', async () => {
  await enable();
  const other = await createUser();
  await agent
    .patch('/api/v1/auth/email-preferences')
    .set(CSRF)
    .send({ notifications: false, urgent_alerts: false, user_id: other.id });
  expect((await mailDAL.preferences(other.id)).notifications).toBe(false);
  expect((await mailDAL.preferences(user.id)).notifications).toBe(false);
});
test('non-donors cannot subscribe to urgent compatible-donor alerts', async () => {
  const recipient = await createUser({ role: 'recipient' });
  const session = await signIn(app, recipient);
  expect(
    (
      await session
        .patch('/api/v1/auth/email-preferences')
        .set(CSRF)
        .send({ notifications: false, urgent_alerts: true })
    ).status
  ).toBe(400);
});
test('existing notifications are not emailed when a user first opts in', async () => {
  await notice();
  await enable();
  const send = fakeSend();
  await email.processPending();
  expect(send).not.toHaveBeenCalled();
});
test('important notifications produce one escaped email and leave the in-app inbox intact', async () => {
  await enable();
  const id = await notice('medicine', 'Approved <img src=x onerror=alert(1)>');
  const send = fakeSend();
  await Promise.all([email.processPending(), email.processPending()]);
  await email.processPending();
  expect(send).toHaveBeenCalledTimes(1);
  expect(send.mock.calls[0][0].html_body).toContain('&lt;img');
  expect(
    (await rows('SELECT status FROM email_outbox WHERE notification_id = ?', [id]))[0]
      .status
  ).toBe('sent');
  expect(
    (await agent.get('/api/v1/notifications')).body.data.some((r) => r.id === id)
  ).toBe(true);
});
test('completed-donation thank-you entries generate a collection confirmation email', async () => {
  await enable();
  await notice('thanks', 'Your donation was confirmed.');
  const send = fakeSend();
  await email.processPending();
  expect(send).toHaveBeenCalledTimes(1);
  expect(send.mock.calls[0][0].subject).toBe('Blood donation completed');
});
test('urgent email is separately opted in and starts only with new urgent alerts', async () => {
  await enable();
  await notice('sos', 'Old urgent alert');
  const send = fakeSend();
  await email.processPending();
  expect(send).not.toHaveBeenCalled();
  await agent
    .patch('/api/v1/auth/email-preferences')
    .set(CSRF)
    .send({ notifications: true, urgent_alerts: true });
  await notice('sos', 'New urgent alert');
  await email.processPending();
  expect(send).toHaveBeenCalledTimes(1);
});
test('bulk SQL alerts from a real urgent blood call are included', async () => {
  await enable(true);
  const admin = await createUser({ role: 'admin' });
  const session = await signIn(app, admin);
  const result = await session.post('/api/v1/calls/blood').set(CSRF).send({
    blood_type_id: 8,
    units_needed: 2,
    urgency: 'sos',
    hospital_name: 'Email QA Hospital',
    city: 'Beirut',
    latitude: 33.89,
    longitude: 35.51
  });
  expect(result.status).toBe(201);
  const send = fakeSend();
  await email.processPending();
  expect(send).toHaveBeenCalledTimes(1);
  expect(send.mock.calls[0][0].subject).toBe('Urgent donor alert');
});
test('rolled-back notifications cannot generate an email', async () => {
  await enable();
  const send = fakeSend();
  const rollback = new Error('rollback fixture');
  await expect(
    db.transaction(async (conn) => {
      await notifications.create(
        [
          new NotificationDTO({
            userId: user.id,
            type: 'medicine',
            message: 'Must roll back'
          })
        ],
        conn
      );
      await email.processPending();
      throw rollback;
    })
  ).rejects.toBe(rollback);
  expect(send).not.toHaveBeenCalled();
  expect(
    await rows("SELECT id FROM email_outbox WHERE kind = 'notification'")
  ).toHaveLength(0);
});
test('opting out cancels a pending delivery without deleting the in-app entry', async () => {
  await enable();
  const id = await notice();
  await mailDAL.insertJob({
    user_id: user.id,
    notification_id: id,
    kind: 'notification',
    recipient: user.email,
    subject: 'Queued',
    text_body: 'Queued',
    html_body: 'Queued'
  });
  await agent
    .patch('/api/v1/auth/email-preferences')
    .set(CSRF)
    .send({ notifications: false, urgent_alerts: false });
  const send = fakeSend();
  await email.processPending();
  expect(send).not.toHaveBeenCalled();
  expect(
    (await rows('SELECT status FROM email_outbox WHERE notification_id = ?', [id]))[0]
      .status
  ).toBe('cancelled');
  expect(await rows('SELECT id FROM notifications WHERE id = ?', [id])).toHaveLength(1);
});
test('email failure records a retry and never undoes the underlying notification', async () => {
  await enable();
  const id = await notice();
  jest
    .spyOn(delivery, 'send')
    .mockRejectedValue(Object.assign(new Error('offline'), { code: 'ECONNECTION' }));
  await email.processPending();
  const [job] = await rows('SELECT * FROM email_outbox WHERE notification_id = ?', [id]);
  expect(job).toMatchObject({
    status: 'pending',
    attempts: 1,
    last_error: 'ECONNECTION'
  });
  expect(await rows('SELECT id FROM notifications WHERE id = ?', [id])).toHaveLength(1);
});
test('a stale worker lease is recovered and a final failure can be manually retried', async () => {
  await enable();
  const id = await notice();
  await mailDAL.insertJob({
    user_id: user.id,
    notification_id: id,
    kind: 'notification',
    recipient: user.email,
    subject: 'Queued',
    text_body: 'Queued',
    html_body: 'Queued'
  });
  await rows(
    "UPDATE email_outbox SET status = 'processing', attempts = 4, locked_at = DATE_SUB(UTC_TIMESTAMP(), INTERVAL 11 MINUTE) WHERE notification_id = ?",
    [id]
  );
  const send = jest.spyOn(delivery, 'send').mockRejectedValue(new Error('offline'));
  await email.processPending();
  expect(
    (await rows('SELECT status FROM email_outbox WHERE notification_id = ?', [id]))[0]
      .status
  ).toBe('failed');
  send.mockResolvedValue('sent');
  await email.retryFailed();
  await email.processPending();
  expect(
    (await rows('SELECT status FROM email_outbox WHERE notification_id = ?', [id]))[0]
      .status
  ).toBe('sent');
});
test('preview delivery creates a private HTML email and redacts the queued auth link afterwards', async () => {
  const { job } = await token();
  await email.processPending();
  const saved = await rows('SELECT * FROM email_outbox WHERE id = ?', [job.id]);
  expect(saved[0]).toMatchObject({
    status: 'previewed',
    text_body: '',
    html_body: '',
    token_hash: null
  });
  const html = await fs.readFile(path.join(config.previewDir, job.id + '.html'), 'utf8');
  expect(html).toContain('Verify email');
  expect(html).toMatch(/token=[A-Za-z0-9_-]{43}/);
});
test('forgot-password response is identical for known, unknown and disabled accounts', async () => {
  const known = await request(app)
    .post('/api/v1/auth/forgot-password')
    .set(CSRF)
    .send({ email: user.email });
  const unknown = await request(app)
    .post('/api/v1/auth/forgot-password')
    .set(CSRF)
    .send({ email: 'missing@test.lb' });
  await rows('UPDATE users SET is_active = FALSE WHERE id = ?', [user.id]);
  const disabled = await request(app)
    .post('/api/v1/auth/forgot-password')
    .set(CSRF)
    .send({ email: user.email });
  expect(known.body).toEqual(unknown.body);
  expect(known.body).toEqual(disabled.body);
  expect(known.status).toBe(200);
});
test('reset consumes its token, revokes all sessions and accepts only the new password', async () => {
  const second = await signIn(app, user);
  const { raw } = await token('reset');
  expect((await reset(raw)).status).toBe(200);
  expect((await agent.get('/api/v1/auth/me')).status).toBe(401);
  expect((await second.get('/api/v1/auth/me')).status).toBe(401);
  expect((await reset(raw)).status).toBe(400);
  expect(
    (
      await request(app)
        .post('/api/v1/auth/login')
        .set(CSRF)
        .send({ email: user.email, password: user.password })
    ).status
  ).toBe(401);
  expect(
    (
      await request(app)
        .post('/api/v1/auth/login')
        .set(CSRF)
        .send({ email: user.email, password: 'NewPassword67890' })
    ).status
  ).toBe(200);
});
test('an expired reset token and a verification token cannot change a password', async () => {
  const { raw } = await token('reset');
  await rows(
    'UPDATE email_tokens SET expires_at = DATE_SUB(UTC_TIMESTAMP(), INTERVAL 1 SECOND)'
  );
  expect((await reset(raw)).status).toBe(400);
  expect((await reset((await token()).raw)).status).toBe(400);
});
test('changing a password invalidates previously-issued reset links', async () => {
  const { raw } = await token('reset');
  expect(
    (
      await agent
        .patch('/api/v1/users/me/password')
        .set(CSRF)
        .send({ current_password: user.password, new_password: 'ManualPassword12345' })
    ).status
  ).toBe(204);
  expect((await reset(raw)).status).toBe(400);
});
test('email writes require the same CSRF protection as the existing API', async () => {
  expect(
    (
      await agent
        .patch('/api/v1/auth/email-preferences')
        .send({ notifications: false, urgent_alerts: false })
    ).status
  ).toBe(403);
  expect(
    (await request(app).post('/api/v1/auth/forgot-password').send({ email: user.email }))
      .status
  ).toBe(403);
});
test('malformed tokens and invalid email/password bodies are rejected', async () => {
  expect((await verify('bad')).status).toBe(400);
  expect(
    (await reset(crypto.randomBytes(32).toString('base64url'), 'short')).status
  ).toBe(400);
  expect(
    (
      await request(app)
        .post('/api/v1/auth/forgot-password')
        .set(CSRF)
        .send({ email: 'not-email' })
    ).status
  ).toBe(400);
});
