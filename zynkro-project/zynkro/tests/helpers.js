'use strict';
process.removeAllListeners('warning');
const path = require('path');
const os = require('os');
const fs = require('fs');
const { load } = require('../src/config');
const { createApp } = require('../src/app');
const sec = require('../src/lib/security');

const UA = 'Mozilla/5.0 (Linux; Android 14) Mobile Safari/537.36';
const PASSWORD = 'Str0ng-test-pass';

/* Uses in-memory SQLite, or PostgreSQL when TEST_DATABASE_URL is set (its public schema is wiped!). */
async function start(overrides = {}, extra = {}) {
  const uploads = fs.mkdtempSync(path.join(os.tmpdir(), 'zynkro-'));
  const config = load({ noEnvFile: true, NODE_ENV: 'test', APP_SECRET: 'test-secret-'.repeat(4), SQLITE_PATH: ':memory:', DATABASE_URL: process.env.TEST_DATABASE_URL || '',
    STORAGE_DIR: uploads, STORAGE_DRIVER: 'disk', SMTP_HOST: '', GEOIP_URL: '', TRUST_PROXY: '1', BASE_URL: 'http://localhost:3000', RATE_LIMIT_SCALE: '50', ...overrides });
  if (config.databaseUrl) {
    const db = await require('../src/db').open(config);
    await db.script('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    await db.close();
  }
  Object.assign(config, extra);
  const ctx = await createApp(config);
  const server = await new Promise((r) => { const s = ctx.app.listen(0, '127.0.0.1', () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  if (!extra.keepBaseUrl) config.allowedHost = base;

  function client({ ua = UA, ip = '203.0.113.10' } = {}) {
    const jar = new Map();
    async function request(method, url, { body, form, raw, headers = {}, csrf = true } = {}) {
      if (csrf && method !== 'GET' && !jar.has('zk_csrf')) await request('GET', '/login');
      const h = { 'user-agent': ua, 'x-forwarded-for': ip, cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '), ...headers };
      if (csrf && jar.has('zk_csrf')) h['x-csrf-token'] = decodeURIComponent(jar.get('zk_csrf'));
      let payload = raw;
      if (body) { h['content-type'] = 'application/json'; payload = JSON.stringify(body); }
      if (form) { h['content-type'] = 'application/x-www-form-urlencoded'; payload = new URLSearchParams({ ...form, _csrf: decodeURIComponent(jar.get('zk_csrf') || '') }).toString(); }
      const res = await fetch(base + url, { method, headers: h, body: payload, redirect: 'manual' });
      for (const c of res.headers.getSetCookie()) {
        const [k, ...v] = c.split(';')[0].split('=');
        if (v.join('=')) jar.set(k, v.join('=')); else jar.delete(k);
      }
      const buf = Buffer.from(await res.arrayBuffer());
      const text = buf.toString('utf8');
      let json; try { json = JSON.parse(text); } catch { json = null; }
      return { status: res.status, text, json, buf, headers: res.headers, location: res.headers.get('location') };
    }
    return { jar, request, get: (u, o) => request('GET', u, o), post: (u, o) => request('POST', u, o), put: (u, o) => request('PUT', u, o), del: (u, o) => request('DELETE', u, o) };
  }
  async function makeAdmin({ email = 'chief@example.com', chief = true, permissions = {} } = {}) {
    const id = sec.id();
    await ctx.db.run('INSERT INTO admins (id, email, name, password_hash, is_chief, permissions, created_at) VALUES (?,?,?,?,?,?,?)',
      id, email, chief ? 'Test Chief' : 'Test Admin', await sec.hashPassword(PASSWORD), chief ? 1 : 0, JSON.stringify(permissions), new Date().toISOString());
    const c = client();
    const r = await c.post('/admin/login', { form: { email, password: PASSWORD } });
    if (r.status !== 303) throw new Error('admin login failed ' + r.status);
    return { c, id };
  }
  const stop = async () => { await new Promise((r) => { server.closeAllConnections(); server.close(r); }); await ctx.db.close(); fs.rmSync(uploads, { recursive: true, force: true }); };
  return { ctx, config, client, makeAdmin, stop, base };
}
module.exports = { start, PASSWORD };
