'use strict';
const request = require('supertest');
const { WebSocket } = require('ws');
const { createApp } = require('../src/app');
const { attachLive } = require('../src/PL/live');
const db = require('../src/DAL/db');
const { cleanDatabase, createUser, CSRF } = require('./helpers');
let server, stop, origin, address;
let clients = [];
beforeEach(async () => {
  await cleanDatabase();
  server = createApp().listen(0, '127.0.0.1');
  await new Promise((resolve) => server.on('listening', resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
  address = origin.replace('http:', 'ws:') + '/api/live';
  stop = attachLive(server, { intervalMs: 50 });
});
afterEach(async () => {
  for (const client of clients) client.terminate();
  clients = [];
  await stop();
  await new Promise((resolve) => server.close(resolve));
});
afterAll(() => db.close());

test('business revision changes only after a successful transaction commits', async () => {
  const changes = require('../src/shared/liveChanges');
  const user = await createUser({});
  const before = changes.current();
  await db.transaction(async (conn) => {
    await db.query('UPDATE users SET city = ? WHERE id = ?', ['Tripoli', user.id], conn);
    expect(changes.current()).toBe(before);
  });
  expect(changes.current()).not.toBe(before);
});
test('a rolled-back business update sends no global invalidation', async () => {
  const changes = require('../src/shared/liveChanges');
  const user = await createUser({});
  const before = changes.current();
  await expect(
    db.transaction(async (conn) => {
      await db.query(
        'UPDATE users SET city = ? WHERE id = ?',
        ['Tripoli', user.id],
        conn
      );
      throw new Error('rollback business data');
    })
  ).rejects.toThrow('rollback business data');
  expect(changes.current()).toBe(before);
});
test('session and notification read persistence do not trigger global refresh loops', async () => {
  const changes = require('../src/shared/liveChanges');
  const user = await createUser({}),
    cookie = await login(user);
  const before = changes.current();
  await request(server).get('/api/v1/auth/me').set('Cookie', cookie).expect(200);
  await notice(user);
  await request(server)
    .patch('/api/v1/notifications/read-all')
    .set('Cookie', cookie)
    .set(CSRF)
    .expect(200);
  expect(changes.current()).toBe(before);
});
test('the public socket contains only an invalidation signal, never a private inbox', async () => {
  const ws = new WebSocket(address + '/public', { headers: { Origin: origin } });
  clients.push(ws);
  const messages = [];
  ws.on('message', (data) => messages.push(JSON.parse(data)));
  await new Promise((resolve, reject) => {
    ws.once('open', resolve);
    ws.once('error', reject);
  });
  await until(() => messages.length);
  await createUser({});
  await until(() => messages.length >= 2);
  expect(messages.every((message) => message.type === 'data-changed')).toBe(true);
  expect(Object.keys(messages[0]).sort()).toEqual(['revision', 'type']);
});
async function login(user) {
  const response = await request(server).post('/api/v1/auth/login').set(CSRF).send(user);
  expect(response.status).toBe(200);
  return response.headers['set-cookie'][0].split(';')[0];
}
async function connect(cookie, extra = {}) {
  const ws = new WebSocket(address, {
    headers: { Origin: origin, ...(cookie ? { Cookie: cookie } : {}), ...extra }
  });
  clients.push(ws);
  ws.messages = [];
  ws.updates = [];
  ws.on('message', (data) => {
    const message = JSON.parse(data);
    if (message.type === 'notifications') ws.messages.push(message);
    else ws.updates.push(message);
  });
  await new Promise((resolve, reject) => {
    ws.once('open', resolve);
    ws.once('error', reject);
    ws.once('unexpected-response', (_req, res) => {
      res.resume();
      ws.terminate();
      reject(new Error(String(res.statusCode)));
    });
  });
  return ws;
}
async function until(check) {
  const end = Date.now() + 3000;
  while (!check()) {
    if (Date.now() > end) throw new Error('Timed out waiting for live update.');
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}
async function notice(user, text = 'Private donor update') {
  await db.query(
    "INSERT INTO notifications (user_id, type, message, link) VALUES (?, 'donation', ?, '#/donor')",
    [user.id, text]
  );
}

test('anonymous connections cannot subscribe', async () => {
  await expect(connect()).rejects.toThrow('401');
});
test('a foreign website cannot reuse a signed-in session', async () => {
  const cookie = await login(await createUser({}));
  await expect(connect(cookie, { Origin: 'https://untrusted.example' })).rejects.toThrow(
    '403'
  );
});
test('an absent Origin and a tampered cookie are refused', async () => {
  const cookie = await login(await createUser({}));
  await expect(connect(cookie, { Origin: '' })).rejects.toThrow('403');
  await expect(connect(cookie + 'x')).rejects.toThrow('401');
});
test('each connection receives only its own small snapshot', async () => {
  const a = await createUser({}),
    b = await createUser({});
  const first = await connect(await login(a)),
    second = await connect(await login(b));
  await until(() => first.messages.length && second.messages.length);
  await notice(a, 'Secret text never sent over the socket');
  await until(() => first.messages.at(-1).count === 1);
  expect(second.messages.at(-1).count).toBe(0);
  expect(Object.keys(first.messages.at(-1)).sort()).toEqual([
    'count',
    'latest',
    'total',
    'type'
  ]);
  expect(JSON.stringify(first.messages)).not.toContain('Secret');
});
test('same-user parallel sessions synchronize and REST read-all updates every tab', async () => {
  const user = await createUser({});
  const cookie = await login(user),
    anotherCookie = await login(user);
  const a = await connect(cookie),
    b = await connect(anotherCookie);
  await notice(user);
  await until(() => a.messages.at(-1)?.count === 1 && b.messages.at(-1)?.count === 1);
  const response = await request(server)
    .patch('/api/v1/notifications/read-all')
    .set('Cookie', cookie)
    .set(CSRF);
  expect(response.status).toBe(200);
  await until(() => a.messages.at(-1)?.count === 0 && b.messages.at(-1)?.count === 0);
});
test('rolled-back notifications are never pushed', async () => {
  const user = await createUser({}),
    ws = await connect(await login(user));
  await until(() => ws.messages.length);
  await expect(
    db.transaction(async (conn) => {
      await db.query(
        "INSERT INTO notifications (user_id, type, message) VALUES (?, 'donation', 'not committed')",
        [user.id],
        conn
      );
      await new Promise((resolve) => setTimeout(resolve, 150));
      throw new Error('rollback');
    })
  ).rejects.toThrow('rollback');
  expect(ws.messages.every((message) => message.count === 0)).toBe(true);
});
test('logout closes the matching socket but another session remains valid', async () => {
  const user = await createUser({}),
    cookie = await login(user),
    secondCookie = await login(user);
  const first = await connect(cookie),
    second = await connect(secondCookie);
  const closed = new Promise((resolve) => first.once('close', resolve));
  await request(server)
    .post('/api/v1/auth/logout')
    .set('Cookie', cookie)
    .set(CSRF)
    .expect(204);
  expect(await closed).toBe(4001);
  await notice(user);
  await until(() => second.messages.at(-1)?.count === 1);
});
test.each(['password change', 'deactivation', 'expiry'])(
  '%s revokes a connected socket',
  async (reason) => {
    const user = await createUser({}),
      ws = await connect(await login(user));
    const closed = new Promise((resolve) => ws.once('close', resolve));
    if (reason === 'password change')
      await db.query(
        'UPDATE users SET session_version = session_version + 1 WHERE id = ?',
        [user.id]
      );
    else if (reason === 'deactivation')
      await db.query('UPDATE users SET is_active = FALSE WHERE id = ?', [user.id]);
    else
      await db.query(
        'UPDATE sessions SET expires_at = DATE_SUB(UTC_TIMESTAMP(), INTERVAL 1 SECOND) WHERE user_id = ?',
        [user.id]
      );
    expect(await closed).toBe(4001);
  }
);
test('client messages cannot choose another owner or mutate records', async () => {
  const user = await createUser({}),
    ws = await connect(await login(user));
  const closed = new Promise((resolve) => ws.once('close', resolve));
  ws.send(JSON.stringify({ type: 'subscribe', user_id: 1 }));
  expect(await closed).toBe(1008);
  const [row] = await db.query('SELECT COUNT(*) AS count FROM notifications');
  expect(Number(row.count)).toBe(0);
});
test('oversized client frames are refused', async () => {
  const ws = await connect(await login(await createUser({})));
  const closed = new Promise((resolve) => ws.once('close', resolve));
  ws.send('x'.repeat(2048));
  expect(await closed).toBe(1009);
});
test('idle unchanged accounts do not receive repeated snapshots', async () => {
  const ws = await connect(await login(await createUser({})));
  await until(() => ws.messages.length);
  await new Promise((resolve) => setTimeout(resolve, 180));
  expect(ws.messages).toHaveLength(1);
});
test('at most ten sockets can share one session', async () => {
  const cookie = await login(await createUser({}));
  for (let i = 0; i < 10; i++) await connect(cookie);
  await expect(connect(cookie)).rejects.toThrow('429');
});
