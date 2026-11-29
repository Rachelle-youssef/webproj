// External email delivery belongs to the DAL, just like external hospital lookup.
'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const nodemailer = require('nodemailer');
const config = require('../config/email');
let transporter;
function transport() {
  if (!transporter)
    transporter = nodemailer.createTransport(
      config.mode === 'smtp' ? config.smtp : { jsonTransport: true }
    );
  return transporter;
}
async function send(job) {
  const message = {
    from: config.from,
    to: job.recipient,
    subject: job.subject,
    text: job.text_body,
    html: job.html_body,
    messageId: `<lifelink-${job.id}@${new URL(config.appUrl).hostname}>`
  };
  if (config.mode === 'off') throw new Error('EMAIL_DISABLED');
  const result = await transport().sendMail(message);
  if (config.mode === 'preview') {
    await fs.mkdir(config.previewDir, { recursive: true });
    await fs.writeFile(path.join(config.previewDir, `${job.id}.json`), result.message, {
      mode: 0o600
    });
    await fs.writeFile(path.join(config.previewDir, `${job.id}.html`), job.html_body, {
      mode: 0o600
    });
    return 'previewed';
  }
  if (!result.accepted?.length || result.rejected?.length)
    throw new Error('SMTP_RECIPIENT_REJECTED');
  return 'sent';
}
async function verify() {
  if (config.mode === 'smtp') await transport().verify();
  return config.mode;
}
function close() {
  transporter?.close();
}
module.exports = { send, verify, close };
