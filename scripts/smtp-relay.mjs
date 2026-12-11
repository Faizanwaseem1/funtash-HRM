import http from 'node:http';
import fs from 'node:fs';
import nodemailer from 'nodemailer';

const env = {};
if (fs.existsSync('.env.local')) {
  for (const line of fs.readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (match) env[match[1]] = match[2].replace(/^(['"])(.*)\1$/, '$2');
  }
}
const value = name => env[name] || process.env[name];
const port = Number(value('SMTP_RELAY_PORT') || 8788);
const host = value('SMTP_HOST') || 'funtashtechnologies.com';
const user = value('SMTP_USER') || value('COMMUNICATION_SENDER_EMAIL');
const password = value('SMTP_PASSWORD');
const sender = value('COMMUNICATION_SENDER_EMAIL') || user;

if (!user || !password) {
  throw new Error('Set SMTP_USER and SMTP_PASSWORD in .env.local before starting the relay.');
}

const transporter = nodemailer.createTransport({
  host,
  port: Number(value('SMTP_PORT') || 465),
  secure: String(value('SMTP_SECURE') || 'true').toLowerCase() === 'true',
  auth: { user, pass: password },
});

const server = http.createServer((request, response) => {
  if (request.method !== 'POST' || request.url !== '/send') {
    response.writeHead(404);
    response.end();
    return;
  }
  let raw = '';
  request.on('data', chunk => { raw += chunk; });
  request.on('end', async () => {
    try {
      const body = JSON.parse(raw);
      const recipients = Array.isArray(body.recipients) ? body.recipients : [];
      if (!recipients.length || !body.subject || !body.message) throw new Error('Invalid email payload.');
      await transporter.sendMail({
        from: `${value('COMMUNICATION_SENDER_NAME') || 'Funtash HRM'} <${sender}>`,
        to: recipients,
        subject: body.subject,
        text: body.message,
      });
      response.writeHead(202, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ accepted: recipients.length }));
    } catch (error) {
      response.writeHead(502, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ error: error instanceof Error ? error.message : 'SMTP send failed.' }));
    }
  });
});

server.listen(port, '127.0.0.1', () => {
  console.log(`Local SMTP relay listening on http://127.0.0.1:${port}`);
});
