'use strict';
const crypto = require('crypto');
const { promisify } = require('util');
const scrypt = promisify(crypto.scrypt);
const N = 32768, R = 8, P = 1;

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt, 64, { N, r: R, p: P, maxmem: 128 * 1024 * 1024 });
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64')}$${key.toString('base64')}`;
}
let dummy;
/* Always does the same work, even for unknown accounts, to avoid timing-based enumeration. */
async function verifyPassword(password, stored) {
  if (!stored) { dummy = dummy || await hashPassword('dummy-password-x'); await verifyPassword(password, dummy); return false; }
  const [, n, r, p, salt, key] = stored.split('$');
  const want = Buffer.from(key, 'base64');
  const got = await scrypt(String(password), Buffer.from(salt, 'base64'), want.length, { N: +n, r: +r, p: +p, maxmem: 128 * 1024 * 1024 });
  return crypto.timingSafeEqual(got, want);
}
const token = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const hmac = (secret, s) => crypto.createHmac('sha256', secret).update(s).digest('base64url');
const safeEqual = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const id = () => crypto.randomUUID();

const keyFor = (secret) => crypto.createHash('sha256').update('enc:' + secret).digest();
function encrypt(secret, text) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', keyFor(secret), iv);
  const body = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64');
}
function decrypt(secret, blob) {
  try {
    const b = Buffer.from(blob, 'base64'), d = crypto.createDecipheriv('aes-256-gcm', keyFor(secret), b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
  } catch { return ''; }
}
/* In-memory fixed-window limiter (per process). */
function rateLimiter(scale = 1) {
  const hits = new Map();
  return function allow(key, max, windowMs) {
    const now = Date.now();
    if (hits.size > 10000) for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
    let h = hits.get(key);
    if (!h || h.reset < now) hits.set(key, (h = { n: 0, reset: now + windowMs }));
    return ++h.n <= max * scale;
  };
}
module.exports = { hashPassword, verifyPassword, token, sha256, hmac, safeEqual, id, encrypt, decrypt, rateLimiter };
