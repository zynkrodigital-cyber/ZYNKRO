'use strict';
const express = require('express');
const net = require('net');
const path = require('path');
const { open, migrate } = require('./db');
const { storage } = require('./lib/storage');
const sec = require('./lib/security');
const { HttpError } = require('./lib/validate');
const views = require('./views/layout');

const parseCookies = (header = '') => Object.fromEntries(header.split(';').map((c) => c.trim().split('=')).filter((c) => c.length > 1).map(([k, ...v]) => [k, decodeURIComponent(v.join('='))]));
const normalizeIp = (ip = '') => (ip.startsWith('::ffff:') ? ip.slice(7) : ip);

async function createApp(config, { db: existing } = {}) {
  const db = existing || await open(config);
  await migrate(db);
  const app = express();
  const ctx = { app, db, config, store: storage(db, config), limit: sec.rateLimiter(config.rateLimitScale) };
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy || false);
  app.set('query parser', 'simple');

  const cookie = (res, name, value, { maxAge, httpOnly = true, sameSite = 'Lax' } = {}) => {
    const secure = config.baseUrl.startsWith('https:') || sameSite === 'None';
    res.append('Set-Cookie', `${name}=${encodeURIComponent(value)}; Path=/; SameSite=${sameSite}${httpOnly ? '; HttpOnly' : ''}${secure ? '; Secure' : ''}${maxAge === undefined ? '' : `; Max-Age=${maxAge}`}`);
  };
  ctx.cookie = cookie;

  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
      'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    });
    if (config.baseUrl.startsWith('https:')) res.set('Strict-Transport-Security', 'max-age=15552000');
    req.clientIp = normalizeIp(req.ip);
    req.cookies = parseCookies(req.headers.cookie);
    next();
  });

  app.get('/health', async (req, res) => {
    try { await db.get('SELECT 1 AS ok'); res.json({ status: 'ok', database: db.type }); }
    catch { res.status(503).json({ status: 'error', database: 'unavailable' }); }
  });

  // IP restrictions (IPv4, IPv6 and CIDR ranges)
  let blockList = null;
  ctx.reloadBlocks = () => { blockList = null; };
  ctx.buildBlockList = (rows) => {
    const list = new net.BlockList();
    for (const { ip } of rows) {
      const [addr, prefix] = ip.split('/'), family = net.isIP(addr) === 6 ? 'ipv6' : 'ipv4';
      if (prefix === undefined) list.addAddress(addr, family); else list.addSubnet(addr, Number(prefix), family);
    }
    return list;
  };
  ctx.isBlocked = (list, ip) => net.isIP(ip) > 0 && list.check(ip, net.isIP(ip) === 6 ? 'ipv6' : 'ipv4');
  app.use(async (req, res, next) => {
    blockList = blockList || ctx.buildBlockList(await db.all('SELECT ip FROM ip_blocks'));
    if (ctx.isBlocked(blockList, req.clientIp)) return res.status(403).type('text').send('Access from your network has been restricted.');
    next();
  });

  app.use(express.static(path.join(config.root, 'public'), { maxAge: config.production ? '1h' : 0 }));
  app.use(express.urlencoded({ extended: false, limit: '64kb' }));
  app.use(express.json({ limit: '3mb' }));

  // Sessions
  ctx.startSession = async (res, kind, userId, req, extra = {}) => {
    const token = sec.token(), hours = extra.impersonatorId ? 0.5 : kind === 'admin' ? 8 : 24 * 7;
    await db.run('INSERT INTO sessions (token_hash, kind, user_id, impersonator_id, impersonation_reason, created_at, expires_at, ip, user_agent) VALUES (?,?,?,?,?,?,?,?,?)',
      sec.sha256(token), kind, userId, extra.impersonatorId || null, extra.reason || null, new Date().toISOString(),
      new Date(Date.now() + hours * 3600e3).toISOString(), req.clientIp, String(req.get('user-agent') || '').slice(0, 200));
    cookie(res, kind === 'admin' ? 'zk_admin' : 'zk_user', token, { maxAge: hours * 3600, sameSite: kind === 'admin' ? 'Strict' : 'Lax' });
  };
  ctx.endSession = async (req, res, kind) => {
    const name = kind === 'admin' ? 'zk_admin' : 'zk_user';
    if (req.cookies[name]) await db.run('DELETE FROM sessions WHERE token_hash = ?', sec.sha256(req.cookies[name]));
    cookie(res, name, '', { maxAge: 0 });
  };
  const session = async (req, name, kind) => req.cookies[name]
    ? db.get('SELECT * FROM sessions WHERE token_hash = ? AND kind = ? AND expires_at > ?', sec.sha256(req.cookies[name]), kind, new Date().toISOString())
    : null;
  app.use(async (req, res, next) => {
    const a = await session(req, 'zk_admin', 'admin');
    if (a) {
      const admin = await db.get("SELECT id, email, name, is_chief, permissions, status FROM admins WHERE id = ? AND status = 'active'", a.user_id);
      if (admin) req.admin = { ...admin, permissions: JSON.parse(admin.permissions) };
    }
    const c = await session(req, 'zk_user', 'customer');
    if (c) {
      const customer = await db.get('SELECT id, email, name, phone, status, created_at, last_login_at, password_hash FROM customers WHERE id = ?', c.user_id);
      if (customer?.status === 'active' && c.impersonator_id) {
        // Impersonation is only valid while the same administrator is still signed in and authorised.
        if (req.admin?.id === c.impersonator_id && (req.admin.is_chief || req.admin.permissions.customers >= 2)) {
          req.impersonator = { id: req.admin.id, name: req.admin.name, reason: c.impersonation_reason };
          req.customer = customer;
        }
      } else if (customer?.status === 'active') req.customer = customer;
      if (req.customer) { req.customer.hasPassword = !!customer.password_hash; delete req.customer.password_hash; }
    }
    next();
  });

  // CSRF: signed double-submit cookie plus Origin check
  app.use((req, res, next) => {
    const [r, sig] = String(req.cookies.zk_csrf || '').split('.');
    let token = req.cookies.zk_csrf;
    if (!sig || !sec.safeEqual(sig, sec.hmac(config.secret, 'csrf' + r))) {
      const fresh = sec.token(18);
      token = `${fresh}.${sec.hmac(config.secret, 'csrf' + fresh)}`;
      cookie(res, 'zk_csrf', token, { httpOnly: false });
      req.csrfFresh = true;
    }
    req.csrf = token;
    req.checkCsrf = () => {
      const origin = req.get('origin');
      if (origin && origin !== 'null') {
        let host; try { host = new URL(origin).host; } catch { host = ''; }
        if (host !== req.get('host') && host !== new URL(config.baseUrl).host) throw new HttpError(403, 'Cross-site request refused.');
      }
      const sent = req.get('x-csrf-token') || req.body?._csrf;
      if (req.csrfFresh || !sent || !sec.safeEqual(sent, token)) throw new HttpError(403, 'Your session expired. Reload the page and try again.');
    };
    const safe = ['GET', 'HEAD', 'OPTIONS'].includes(req.method) || /^\/auth\/oauth\/apple\/callback$/.test(req.path);
    if (!safe) req.checkCsrf();
    next();
  });

  require('./routes/site')(ctx);
  require('./routes/profile')(ctx);
  require('./routes/account')(ctx);
  require('./routes/admin')(ctx);

  app.use((req, res) => {
    if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'Not found' });
    views.message(ctx, req, res, 404, 'Page not found', 'The page you asked for does not exist or is not available.');
  });
  app.use((err, req, res, next) => {
    const status = err.status || err.statusCode || 500;
    if (status >= 500) console.error(`[error] ${req.method} ${req.path}: ${err.stack || err.message}`);
    if (res.headersSent) return res.end();
    const msg = status >= 500 ? 'Something went wrong on our side. Please try again.'
      : err.type === 'entity.too.large' ? 'The submitted data is too large.' : err.message;
    if (req.path.startsWith('/api/')) return res.status(status).json({ error: msg, fields: err.fields });
    views.message(ctx, req, res, status, status >= 500 ? 'Server error' : 'Request not completed', msg);
  });
  return ctx;
}
module.exports = { createApp };
