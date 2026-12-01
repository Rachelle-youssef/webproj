// Swagger caching: the API documentation is sent with HTTP cache headers,
// and a repeated request with the same ETag gets "304 Not Modified" (no body).
'use strict';

const request = require('supertest');
const { createApp } = require('../src/app');
const db = require('../src/DAL/db');
const app = createApp();
afterAll(() => db.close());

test('the OpenAPI description can be cached by the browser', async () => {
  const res = await request(app).get('/api/openapi.json');
  expect(res.status).toBe(200);
  expect(res.headers['cache-control']).toBe('public, max-age=600');
  expect(res.headers.etag).toBeDefined();
});

test('an unchanged OpenAPI description is answered with 304 Not Modified', async () => {
  const first = await request(app).get('/api/openapi.json');
  const second = await request(app)
    .get('/api/openapi.json')
    .set('If-None-Match', first.headers.etag);
  expect(second.status).toBe(304);
  expect(second.text).toBe('');
});

test('the Swagger UI page and its files can be cached by the browser', async () => {
  for (const url of ['/api/docs/', '/api/docs/swagger-ui.css', '/api/docs/swagger-ui-init.js']) {
    const res = await request(app).get(url);
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('public, max-age=600');
    expect(res.headers.etag).toBeDefined();
  }
});

test('the rest of the API is not cached by this rule', async () => {
  const res = await request(app).get('/api/v1/health');
  expect(res.headers['cache-control']).not.toBe('public, max-age=600');
});
