'use strict';
/* Real SMTP and OpenID Connect code paths against local stand-in servers. */
const test = require('node:test');
const assert = require('node:assert/strict');
const net = require('net');
const http = require('http');
const crypto = require('crypto');
const { start, PASSWORD } = require('./helpers');

const mails = [];
let smtp, idp, app;
const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
let claims = {};

test.before(async () => {
  smtp = net.createServer((s) => {
    let data = false, body = '';
    s.write('220 test\r\n');
    s.on('data', (d) => {
      if (data) { body += d; if (body.endsWith('\r\n.\r\n')) { data = false; mails.push(body); s.write('250 ok\r\n'); } return; }
      const cmd = d.toString().slice(0, 4);
      if (cmd === 'EHLO') s.write('250-test\r\n250 AUTH PLAIN\r\n');
      else if (cmd === 'DATA') { data = true; body = ''; s.write('354 go\r\n'); }
      else if (cmd === 'QUIT') s.end('221 bye\r\n');
      else s.write(cmd === 'AUTH' ? '235 ok\r\n' : '250 ok\r\n');
    });
  });
  idp = http.createServer((req, res) => {
    const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
    res.setHeader('content-type', 'application/json');
    if (req.url === '/keys') return res.end(JSON.stringify({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1' }] }));
    const data = `${b64({ alg: 'RS256', kid: 'k1' })}.${b64(claims)}`;
    res.end(JSON.stringify({ id_token: `${data}.${crypto.sign('RSA-SHA256', Buffer.from(data), privateKey).toString('base64url')}` }));
  });
  await Promise.all([smtp, idp].map((s) => new Promise((r) => s.listen(0, '127.0.0.1', r))));
  const issuer = `http://127.0.0.1:${idp.address().port}`;
  app = await start({ SMTP_HOST: '127.0.0.1', SMTP_PORT: String(smtp.address().port), SMTP_FROM: 'no-reply@example.com', SMTP_USER: 'u', SMTP_PASS: 'p',
    GOOGLE_CLIENT_ID: 'client-1', GOOGLE_CLIENT_SECRET: 's' },
  { oauthOverride: { google: { auth: `${issuer}/auth`, token: `${issuer}/token`, jwks: `${issuer}/keys`, issuer: () => issuer } } });
});
test.after(async () => { await app.stop(); smtp.close(); idp.closeAllConnections(); idp.close(); });

test('password reset email is delivered over SMTP and the link works', async () => {
  const c = app.client();
  await c.post('/register', { form: { name: 'Meera', email: 'meera@example.com', password: PASSWORD } });
  const known = await c.post('/forgot', { form: { email: 'meera@example.com' } });
  const unknown = await c.post('/forgot', { form: { email: 'ghost@example.com' } });
  assert.equal(known.text.replace(/value="[^"]*"/g, ''), unknown.text.replace(/value="[^"]*"/g, ''), 'identical response');
  for (let i = 0; i < 50 && !mails.length; i++) await new Promise((r) => setTimeout(r, 40));
  assert.equal(mails.length, 1);
  const text = Buffer.from(mails[0].split('\r\n\r\n')[1].replace(/\r\n\.\r\n$/, ''), 'base64').toString();
  const token = text.match(/reset\?token=([\w-]+)/)[1];
  assert.match((await c.post('/reset', { form: { token, password: 'Fresh-password-9' } })).text, /Password changed/);
  for (let i = 0; i < 50 && (await app.ctx.db.get('SELECT COUNT(*) AS n FROM email_log')).n < 1; i++) await new Promise((r) => setTimeout(r, 40));
  assert.equal((await app.ctx.db.get('SELECT status FROM email_log')).status, 'sent');
});

async function oauthSignIn(email, extra = {}) {
  const c = app.client();
  const begin = await c.get('/auth/oauth/google');
  assert.equal(begin.status, 302);
  const q = new URL(begin.location).searchParams;
  assert.equal(q.get('code_challenge_method'), 'S256');
  claims = { iss: `http://127.0.0.1:${idp.address().port}`, aud: 'client-1', sub: 'sub-' + email, email, email_verified: true, name: 'O User', nonce: q.get('nonce'), exp: Math.floor(Date.now() / 1000) + 300, ...extra };
  return { c, res: await c.get(`/auth/oauth/google/callback?code=abc&state=${q.get('state')}`) };
}
test('OIDC sign-in creates a session; forged claims and state are rejected', async () => {
  const good = await oauthSignIn('new@example.com');
  assert.equal(good.res.status, 303);
  assert.match((await good.c.get('/account')).text, /Hello, O User/);
  assert.equal((await oauthSignIn('x@example.com', { aud: 'someone-else' })).res.status, 400);
  assert.equal((await oauthSignIn('x@example.com', { nonce: 'wrong' })).res.status, 400);
  const c = app.client();
  await c.get('/auth/oauth/google');
  assert.equal((await c.get('/auth/oauth/google/callback?code=abc&state=forged')).status, 400);
});
test('OIDC linking removes the password of an unverified pre-registered account', async () => {
  await app.client().post('/register', { form: { name: 'Squatter', email: 'victim@example.com', password: PASSWORD } });
  assert.equal((await oauthSignIn('victim@example.com')).res.status, 303);
  assert.equal((await app.client().post('/login', { form: { email: 'victim@example.com', password: PASSWORD } })).status, 401);
});
test('unconfigured providers say so instead of pretending', async () => {
  const c = app.client();
  assert.equal((await c.get('/auth/oauth/apple')).status, 503);
  const page = (await c.get('/login')).text;
  assert.ok(page.includes('Continue with Google') && !page.includes('Continue with Apple'));
  assert.match(page, /APPLE_CLIENT_ID/);
});
