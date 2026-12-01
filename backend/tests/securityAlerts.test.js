// Regressions for the CodeQL findings. No live database is needed for these checks.
'use strict';
const express = require('express');
const request = require('supertest');
const util = require('node:util');
const { createApp } = require('../src/app');
const { errorHandler } = require('../src/PL/middleware/errorHandler');
const { requireCsrfHeader } = require('../src/PL/middleware/csrf');
const db = require('../src/DAL/db');
const app = createApp();
afterAll(() => db.close());
afterEach(() => jest.restoreAllMocks());

test.each(['/', '/assets/lebanon.json', '/api/openapi.json'])(
  'the public route %s is rate-limited',
  async (url) => {
    const res = await request(app).get(url);
    expect(res.status).toBe(200);
    expect(res.headers['ratelimit-policy']).toBeDefined();
  }
);

test('request text is logged as data rather than used as a format string', () => {
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  errorHandler(
    new Error('internal detail'),
    { method: 'GET', path: '/%s/%d' },
    res,
    () => {}
  );
  const args = log.mock.calls[0];
  expect(args[0]).toBe('[%s] %s %s failed:');
  expect(util.format(...args)).toContain('GET /%s/%d failed:');
  expect(res.json).toHaveBeenCalledWith({
    error: { code: 'INTERNAL_ERROR', message: 'Something went wrong on our side.' }
  });
});

function csrfApp() {
  const target = express();
  target.use(requireCsrfHeader);
  target.post('/change', (req, res) => res.sendStatus(204));
  target.patch('/change', (req, res) => res.sendStatus(204));
  target.delete('/change', (req, res) => res.sendStatus(204));
  target.use(errorHandler);
  return target;
}

test.each(['post', 'patch', 'delete'])(
  '%s refuses a forged request without the custom header',
  async (method) => {
    const client = request(csrfApp());
    const res = await client[method]('/change').set('Origin', 'http://localhost:5500');
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('CSRF_HEADER_MISSING');
  }
);

test.each(['https://evil.example', 'null', 'http://localhost:5500.evil.example'])(
  'rejects the untrusted origin %s even with the header',
  async (origin) => {
    await request(csrfApp())
      .post('/change')
      .set('Origin', origin)
      .set('X-Requested-With', 'LifeLink')
      .expect(403);
  }
);

test('same-origin writes and explicitly allowed origins still work', async () => {
  await request(csrfApp())
    .post('/change')
    .set('Host', 'localhost:3000')
    .set('Origin', 'http://localhost:3000')
    .set('X-Requested-With', 'LifeLink')
    .expect(204);
  await request(csrfApp())
    .post('/change')
    .set('Origin', 'http://localhost:5500')
    .set('X-Requested-With', 'LifeLink')
    .expect(204);
});

test('the custom header is required before a signed-in session can change data', async () => {
  await request(app)
    .post('/api/v1/auth/logout')
    .set('Cookie', 'll_session=s:forged.signature')
    .expect(403);
});
