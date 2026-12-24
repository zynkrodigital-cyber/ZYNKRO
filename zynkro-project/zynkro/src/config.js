'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const ROOT = path.join(__dirname, '..');

function loadEnvFile(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/);
    if (!m || m[1] in process.env) continue;
    process.env[m[1]] = m[2].trim().replace(/^(["'])(.*)\1$/, '$2');
  }
}

function load(overrides = {}) {
  if (!overrides.noEnvFile) loadEnvFile(path.join(ROOT, '.env'));
  const e = { ...process.env, ...overrides };
  const production = e.NODE_ENV === 'production';
  const port = Number(e.PORT || 3000);
  let secret = e.APP_SECRET;
  if (!secret || secret.length < 32) {
    if (production) throw new Error('APP_SECRET (32+ characters) is required in production.');
    // development: persist a generated secret so sessions/Wi-Fi passwords survive restarts
    const f = path.join(ROOT, 'data', '.dev-secret');
    fs.mkdirSync(path.dirname(f), { recursive: true });
    if (!fs.existsSync(f)) fs.writeFileSync(f, crypto.randomBytes(48).toString('hex'), { mode: 0o600 });
    secret = fs.readFileSync(f, 'utf8').trim();
  }
  const rel = (p) => (p === ':memory:' ? p : path.resolve(ROOT, p));
  return {
    env: e, production, port, secret,
    baseUrl: (e.BASE_URL || `http://localhost:${port}`).replace(/\/+$/, ''),
    databaseUrl: e.DATABASE_URL || '',
    pgssl: e.PGSSL === 'require',
    sqlitePath: rel(e.SQLITE_PATH || './data/zynkro.db'),
    storageDriver: e.STORAGE_DRIVER === 'database' ? 'database' : 'disk',
    storageDir: rel(e.STORAGE_DIR || './data/uploads'),
    maxImage: Number(e.MAX_IMAGE_MB || 5) * 1048576,
    maxVideo: Number(e.MAX_VIDEO_MB || 50) * 1048576,
    trustProxy: Number(e.TRUST_PROXY || 0),
    smtp: e.SMTP_HOST ? {
      host: e.SMTP_HOST, port: Number(e.SMTP_PORT || 587), secure: e.SMTP_SECURE === 'true',
      user: e.SMTP_USER, pass: e.SMTP_PASS, from: e.SMTP_FROM || e.SMTP_USER,
    } : null,
    geoipUrl: e.GEOIP_URL || '',
    rateLimitScale: Number(e.RATE_LIMIT_SCALE || 1),
    dedupeSeconds: Number(e.DEDUPE_SECONDS || 30),
    root: ROOT,
  };
}
module.exports = { load };
