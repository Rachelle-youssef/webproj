'use strict';
const path = require('node:path');
const mode = process.env.MAIL_MODE || 'preview';
if (!['off', 'preview', 'smtp'].includes(mode))
  throw new Error('MAIL_MODE must be off, preview or smtp.');
const url = new URL(
  process.env.APP_URL || `http://localhost:${process.env.PORT || 3000}`
);
if (
  !['http:', 'https:'].includes(url.protocol) ||
  url.username ||
  url.password ||
  url.pathname !== '/' ||
  url.search ||
  url.hash
) {
  throw new Error(
    'APP_URL must be the website origin, e.g. https://lifelink.example.com.'
  );
}
if (process.env.NODE_ENV === 'production' && url.protocol !== 'https:')
  throw new Error('APP_URL must use HTTPS in production.');
const port = Number(process.env.SMTP_PORT || 587);
if (!Number.isInteger(port) || port < 1 || port > 65535)
  throw new Error('Invalid SMTP_PORT.');
if (mode === 'smtp' && (!process.env.SMTP_HOST || !process.env.MAIL_FROM))
  throw new Error('SMTP mode needs SMTP_HOST and MAIL_FROM.');
if (
  mode === 'smtp' &&
  Boolean(process.env.SMTP_USER) !== Boolean(process.env.SMTP_PASSWORD)
)
  throw new Error('Set both SMTP_USER and SMTP_PASSWORD, or neither.');
for (const key of ['SMTP_SECURE', 'SMTP_REQUIRE_TLS']) {
  if (process.env[key] && !['true', 'false'].includes(process.env[key]))
    throw new Error(`${key} must be true or false.`);
}
module.exports = Object.freeze({
  mode,
  appUrl: url.origin,
  from: process.env.MAIL_FROM || 'LifeLink <no-reply@lifelink.test>',
  previewDir: path.resolve(
    __dirname,
    process.env.NODE_ENV === 'test' ? '../../.mail-preview-test' : '../../.mail-preview'
  ),
  smtp: {
    host: process.env.SMTP_HOST,
    port,
    secure: process.env.SMTP_SECURE ? process.env.SMTP_SECURE === 'true' : port === 465,
    requireTLS: process.env.SMTP_REQUIRE_TLS !== 'false',
    ...(process.env.SMTP_USER
      ? { auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD } }
      : {}),
    connectionTimeout: 5000,
    greetingTimeout: 5000,
    socketTimeout: 8000,
    disableFileAccess: true,
    disableUrlAccess: true
  }
});
