// A loopback-only SMTP server proves Nodemailer sends real SMTP, without emailing anyone.
'use strict';
const net = require('node:net');
let server,
  delivery,
  rejectRecipient = false;
const messages = [],
  sockets = new Set();
beforeAll(async () => {
  server = net.createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => {});
    socket.write('220 localhost QA SMTP\r\n');
    let buffer = '',
      data = false,
      message = '';
    socket.on('data', (chunk) => {
      buffer += chunk.toString();
      let end;
      while ((end = buffer.indexOf('\r\n')) >= 0) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        if (data) {
          if (line === '.') {
            messages.push(message);
            message = '';
            data = false;
            socket.write('250 Message accepted\r\n');
          } else message += line + '\r\n';
        } else if (/^(EHLO|HELO)/i.test(line))
          socket.write('250-localhost\r\n250 8BITMIME\r\n');
        else if (/^MAIL FROM:/i.test(line)) socket.write('250 Sender accepted\r\n');
        else if (/^RCPT TO:/i.test(line))
          socket.write(
            rejectRecipient ? '550 Recipient rejected\r\n' : '250 Recipient accepted\r\n'
          );
        else if (/^DATA$/i.test(line)) {
          data = true;
          socket.write('354 End with a dot\r\n');
        } else if (/^QUIT$/i.test(line)) socket.end('221 Goodbye\r\n');
        else socket.write('250 OK\r\n');
      }
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  process.env.MAIL_MODE = 'smtp';
  process.env.APP_URL = 'http://localhost:3000';
  process.env.SMTP_HOST = '127.0.0.1';
  process.env.SMTP_PORT = String(server.address().port);
  process.env.SMTP_SECURE = 'false';
  process.env.SMTP_REQUIRE_TLS = 'false';
  process.env.MAIL_FROM = 'LifeLink <qa@lifelink.test>';
  delete process.env.SMTP_USER;
  delete process.env.SMTP_PASSWORD;
  delivery = require('../src/DAL/emailTransport.dal');
});
afterAll(async () => {
  delivery?.close();
  for (const socket of sockets) socket.destroy();
  await new Promise((resolve) => server.close(resolve));
});
test('SMTP configuration verifies and sends the real text/HTML message', async () => {
  expect(await delivery.verify()).toBe('smtp');
  expect(
    await delivery.send({
      id: 1,
      recipient: 'recipient@test.lb',
      subject: 'LifeLink SMTP test',
      text_body: 'A donation update.',
      html_body: '<p>A donation update.</p>'
    })
  ).toBe('sent');
  expect(messages).toHaveLength(1);
  expect(messages[0]).toContain('Subject: LifeLink SMTP test');
  expect(messages[0]).toContain('A donation update.');
});
test('SMTP recipient rejection is reported as a failure, never as sent', async () => {
  rejectRecipient = true;
  await expect(
    delivery.send({
      id: 2,
      recipient: 'reject@test.lb',
      subject: 'Rejected test',
      text_body: 'No delivery',
      html_body: '<p>No delivery</p>'
    })
  ).rejects.toThrow();
  expect(messages).toHaveLength(1);
});
