'use strict';
const net = require('net');
const os = require('os');
const { HttpError, str, date, isEmail, httpUrl, oneOf } = require('../../lib/validate');
const { id } = require('../../lib/security');
const { audit, now, getSetting, setSetting, deliver } = require('../../services/core');
const analytics = require('../../services/analytics');
const { TYPES } = require('../../services/components');
const oauth = require('../../services/oauth');
const { levelOf } = require('../../services/permissions');

const PAGES = { solutions: 'Solutions', how: 'How It Works', network: 'Business Network', about: 'About', ceo: 'About CEO', contact: 'Contact' };
const SECTIONS = { 'home.hero': 'Home: hero', 'home.nfc': 'Home: NFC & QR introduction', 'home.how': 'Home: how it works', 'home.benefits': 'Home: benefits',
  'home.features': 'Home: features', 'home.network': 'Home: network preview', 'home.cta': 'Home: contact call-to-action', 'contact.form': 'Contact: enquiry form',
  'footer.social': 'Footer: social links', 'profile.promo': 'Profiles: "Powered by ZYNKRO" banner' };
const daysAgo = (n) => new Date(Date.now() - n * 86400e3).toISOString().slice(0, 10);

module.exports = ({ ctx, api, need }) => {
  const { db, config } = ctx;

  api.get('/overview', need('overview'), async (req, res) => {
    const one = async (sql) => (await db.get(sql)).n;
    const metrics = {
      businesses: await one('SELECT COUNT(*) AS n FROM businesses'),
      activeBusinesses: await one("SELECT COUNT(*) AS n FROM businesses WHERE status = 'active'"),
      inactiveBusinesses: await one("SELECT COUNT(*) AS n FROM businesses WHERE status <> 'active'"),
      cards: await one('SELECT COUNT(*) AS n FROM cards'),
      assignedCards: await one('SELECT COUNT(*) AS n FROM cards WHERE business_id IS NOT NULL'),
      unassignedCards: await one('SELECT COUNT(*) AS n FROM cards WHERE business_id IS NULL'),
      soldCards: await one("SELECT COUNT(DISTINCT card_id) AS n FROM sales WHERE status = 'completed'"),
      qrScans: await one("SELECT COUNT(*) AS n FROM visits WHERE source = 'qr'"),
      nfcVisits: await one("SELECT COUNT(*) AS n FROM visits WHERE source = 'nfc'"),
      profileViews: await one('SELECT COUNT(*) AS n FROM visits'),
      revenuePaise: await one("SELECT COALESCE(SUM(amount_paise),0) AS n FROM sales WHERE status = 'completed'"),
    };
    const activity = levelOf(req.admin, 'logs') ? await db.all('SELECT ts, actor_name, action, details FROM activity_logs WHERE archived = 0 ORDER BY ts DESC LIMIT 10') : [];
    const trend = await analytics.report(db, { from: daysAgo(13), to: daysAgo(0) });
    res.json({ metrics, activity, series: trend.series });
  });

  api.get('/analytics', need('analytics'), async (req, res) => {
    const to = date(req.query.to, daysAgo(0)), from = date(req.query.from, daysAgo(29));
    if (from > to) throw new HttpError(400, 'The start date must be before the end date.');
    const data = await analytics.report(db, { from, to, businessId: str(req.query.businessId, 40), cardId: str(req.query.cardId, 40),
      source: ['nfc', 'qr', 'profile'].includes(req.query.source) ? req.query.source : '', group: ['week', 'month'].includes(req.query.group) ? req.query.group : 'day' });
    const options = { businesses: await db.all('SELECT id, name FROM businesses ORDER BY name'), cards: await db.all('SELECT id, code FROM cards ORDER BY code') };
    res.json({ ...data, from, to, options });
  });

  /* ---------- page visibility ---------- */
  api.get('/visibility', need('visibility'), async (req, res) => res.json({ pages: PAGES, sections: SECTIONS,
    components: Object.fromEntries(Object.entries(TYPES).map(([k, t]) => [k, t.label])), current: await getSetting(db, 'visibility') }));
  api.put('/visibility', need('visibility', 2), async (req, res) => {
    const pick = (group, keys) => Object.fromEntries(keys.filter((k) => req.body?.[group]?.[k] === false).map((k) => [k, false]));
    const value = { pages: pick('pages', Object.keys(PAGES)), sections: pick('sections', Object.keys(SECTIONS)), components: pick('components', Object.keys(TYPES)) };
    await setSetting(db, 'visibility', value);
    await audit(db, req, 'settings.visibility', { details: JSON.stringify(value) });
    res.json({ ok: true });
  });

  /* ---------- About CEO ---------- */
  api.get('/ceo', need('ceo'), async (req, res) => res.json(await getSetting(db, 'ceo')));
  api.put('/ceo', need('ceo', 2), async (req, res) => {
    const cur = await getSetting(db, 'ceo');
    const out = { published: req.body.published === undefined ? cur.published : !!req.body.published };
    for (const k of ['name', 'biography', 'education', 'experience', 'achievements', 'vision', 'mission', 'additional']) out[k] = str(req.body[k] ?? cur[k], k === 'name' ? 120 : 5000);
    out.photoId = req.body.photoId === undefined ? cur.photoId : str(req.body.photoId, 40);
    await setSetting(db, 'ceo', out);
    if (cur.photoId && cur.photoId !== out.photoId) await ctx.store.remove(cur.photoId);
    await audit(db, req, 'settings.ceo', { details: out.published ? 'published' : 'unpublished' });
    res.json({ ok: true });
  });

  /* ---------- settings ---------- */
  api.get('/settings', need('settings'), async (req, res) => {
    res.json({
      site: await getSetting(db, 'site'), profileDefaults: await getSetting(db, 'profileDefaults'), cardDefaults: await getSetting(db, 'cardDefaults'),
      // Read-only status. Secret values are never returned.
      email: { configured: !!config.smtp, host: config.smtp?.host || '', from: config.smtp?.from || '',
        log: await db.all('SELECT recipient, subject, status, error, created_at FROM email_log ORDER BY created_at DESC LIMIT 20') },
      storage: { driver: config.storageDriver, maxImageMB: config.maxImage / 1048576, maxVideoMB: config.maxVideo / 1048576 },
      database: { type: db.type },
      security: { https: config.baseUrl.startsWith('https:'), production: config.production, trustProxy: config.trustProxy, baseUrl: config.baseUrl, adminSessionHours: 8 },
      oauth: Object.values(oauth.providers(config)).map((p) => ({ name: p.label, configured: p.enabled, missing: p.missing, callback: p.redirectUri })),
    });
  });
  api.put('/settings', need('settings', 2), async (req, res) => {
    if (req.body.site) {
      const cur = await getSetting(db, 'site'), s = req.body.site, out = {};
      for (const k of Object.keys(cur)) out[k] = str(s[k] ?? cur[k], k === 'address' ? 300 : 200);
      for (const k of ['accent', 'accent2']) if (!/^#[0-9a-f]{6}$/i.test(out[k])) throw new HttpError(400, 'Colours must look like #2f7bff.');
      for (const k of ['instagram', 'facebook', 'youtube', 'linkedin']) if ((out[k] = httpUrl(out[k])) === null) throw new HttpError(400, `Invalid ${k} address.`);
      if (out.contactEmail && !isEmail(out.contactEmail)) throw new HttpError(400, 'Invalid contact email.');
      if (!out.title || !out.brandName) throw new HttpError(400, 'Title and brand name are required.');
      await setSetting(db, 'site', out);
    }
    if (req.body.profileDefaults) {
      const p = req.body.profileDefaults;
      await setSetting(db, 'profileDefaults', { preset: str(p.preset, 20), buttonStyle: str(p.buttonStyle, 20), header: str(p.header, 20) });
    }
    if (req.body.cardDefaults) await setSetting(db, 'cardDefaults', { size: oneOf(req.body.cardDefaults.size, ['landscape', 'portrait', 'square'], 'card size') });
    await audit(db, req, 'settings.updated');
    res.json({ ok: true });
  });
  api.post('/settings/test-email', need('settings', 2), async (req, res) => {
    const delivery = await deliver(db, config, { to: req.admin.email, subject: 'ZYNKRO DIGITAL test email', text: 'Email delivery is working.' });
    res.json({ delivery });
  });

  /* ---------- enquiries ---------- */
  api.get('/enquiries', need('enquiries'), async (req, res) => {
    const q = str(req.query.q, 80).toLowerCase(), status = str(req.query.status, 20), per = 20, pg = Math.max(1, +req.query.page || 1);
    let where = '1=1'; const args = [];
    if (q) { where += ' AND (LOWER(name) LIKE ? OR LOWER(email) LIKE ? OR LOWER(message) LIKE ?)'; args.push(`%${q}%`, `%${q}%`, `%${q}%`); }
    if (status) { where += ' AND status = ?'; args.push(status); }
    const total = (await db.get(`SELECT COUNT(*) AS n FROM enquiries WHERE ${where}`, ...args)).n;
    res.json({ rows: await db.all(`SELECT * FROM enquiries WHERE ${where} ORDER BY created_at DESC LIMIT ${per} OFFSET ${(pg - 1) * per}`, ...args), total, page: pg, per });
  });
  api.put('/enquiries/:id', need('enquiries', 2), async (req, res) => {
    const r = await db.run('UPDATE enquiries SET status = ?, notes = ? WHERE id = ?', oneOf(req.body.status, ['new', 'in_progress', 'closed'], 'status'), str(req.body.notes, 2000), req.params.id);
    if (!r.changes) throw new HttpError(404, 'Enquiry not found.');
    await audit(db, req, 'enquiry.updated', { entity: 'enquiry', entityId: req.params.id });
    res.json({ ok: true });
  });
  api.delete('/enquiries/:id', need('enquiries', 3), async (req, res) => {
    await db.run('DELETE FROM enquiries WHERE id = ?', req.params.id);
    await audit(db, req, 'enquiry.deleted', { entity: 'enquiry', entityId: req.params.id });
    res.json({ ok: true });
  });

  /* ---------- activity logs: filtered and sorted in the database, then paginated ---------- */
  api.get('/logs', need('logs'), async (req, res) => {
    const q = str(req.query.q, 80).toLowerCase(), actorType = str(req.query.actorType, 20), from = date(req.query.from), to = date(req.query.to);
    const sort = ['ts', 'actor_name', 'action', 'entity'].includes(req.query.sort) ? req.query.sort : 'ts';
    const dir = req.query.dir === 'asc' ? 'ASC' : 'DESC', per = 25, pg = Math.max(1, +req.query.page || 1);
    let where = 'archived = ?'; const args = [req.query.archived === '1' ? 1 : 0];
    if (q) { where += ' AND (LOWER(action) LIKE ? OR LOWER(actor_name) LIKE ? OR LOWER(details) LIKE ?)'; args.push(`%${q}%`, `%${q}%`, `%${q}%`); }
    if (actorType) { where += ' AND actor_type = ?'; args.push(actorType); }
    if (from) { where += ' AND ts >= ?'; args.push(from); }
    if (to) { where += ' AND ts <= ?'; args.push(to + 'T23:59:59.999Z'); }
    const total = (await db.get(`SELECT COUNT(*) AS n FROM activity_logs WHERE ${where}`, ...args)).n;
    res.json({ rows: await db.all(`SELECT * FROM activity_logs WHERE ${where} ORDER BY ${sort} ${dir}, id LIMIT ${per} OFFSET ${(pg - 1) * per}`, ...args), total, page: pg, per });
  });
  api.post('/logs/:id/archive', need('logs', 2), async (req, res) => {
    await db.run('UPDATE activity_logs SET archived = ? WHERE id = ?', req.body.archived === false ? 0 : 1, req.params.id);
    await audit(db, req, 'log.archived', { entity: 'log', entityId: req.params.id });
    res.json({ ok: true });
  });
  api.delete('/logs/:id', need('logs', 3), async (req, res) => {
    const r = await db.run('DELETE FROM activity_logs WHERE id = ? AND critical = 0', req.params.id);
    if (!r.changes) throw new HttpError(403, 'Security and accountability records cannot be deleted.');
    await audit(db, req, 'log.deleted', { entity: 'log', entityId: req.params.id });
    res.json({ ok: true });
  });

  /* ---------- system status ---------- */
  api.get('/status', need('status'), async (req, res) => {
    const started = Date.now();
    await db.get('SELECT 1 AS ok');
    res.json({ database: { type: db.type, ok: true, latencyMs: Date.now() - started }, node: process.version, platform: `${os.platform()} ${os.release()}`,
      uptimeSeconds: Math.round(process.uptime()), memoryMB: Math.round(process.memoryUsage().rss / 1048576), storage: config.storageDriver,
      emailConfigured: !!config.smtp, migrations: (await db.all('SELECT name, applied_at FROM schema_migrations ORDER BY name')) });
  });

  /* ---------- IP restrictions (Settings permission) ---------- */
  api.get('/ip-blocks', need('settings'), async (req, res) => {
    const q = `%${str(req.query.q, 60).toLowerCase()}%`;
    res.json({ rows: await db.all('SELECT * FROM ip_blocks WHERE LOWER(ip) LIKE ? OR LOWER(reason) LIKE ? OR LOWER(admin_name) LIKE ? ORDER BY created_at DESC', q, q, q), yourIp: req.clientIp, geolocation: !!config.geoipUrl });
  });
  api.post('/ip-blocks', need('settings', 2), async (req, res) => {
    const raw = str(req.body.ip, 60).toLowerCase(), [addr, prefix, extra] = raw.split('/'), family = net.isIP(addr), reason = str(req.body.reason, 200);
    const max = family === 6 ? 128 : 32, min = family === 6 ? 16 : 8;
    if (!family || extra !== undefined || (prefix !== undefined && (!/^\d+$/.test(prefix) || +prefix < min || +prefix > max))) throw new HttpError(400, 'Enter a valid IPv4 or IPv6 address or CIDR range.');
    if (!reason) throw new HttpError(400, 'A reason is required.');
    if (ctx.isBlocked(ctx.buildBlockList([{ ip: raw }]), req.clientIp)) throw new HttpError(409, 'That would block your own connection.');
    await db.run('INSERT INTO ip_blocks (id, ip, reason, admin_name, created_at) VALUES (?,?,?,?,?)', id(), raw, reason, req.admin.name, now())
      .catch((e) => { if (/unique|duplicate/i.test(e.message)) throw new HttpError(409, 'Already blocked.'); throw e; });
    ctx.reloadBlocks();
    await audit(db, req, 'ip.blocked', { details: `${raw}: ${reason}` });
    res.status(201).json({ ok: true });
  });
  api.delete('/ip-blocks/:id', need('settings', 2), async (req, res) => {
    const row = await db.get('SELECT ip FROM ip_blocks WHERE id = ?', req.params.id);
    if (!row) throw new HttpError(404, 'Not found.');
    await db.run('DELETE FROM ip_blocks WHERE id = ?', req.params.id);
    ctx.reloadBlocks();
    await audit(db, req, 'ip.unblocked', { details: row.ip });
    res.json({ ok: true });
  });
  api.get('/ip-lookup', need('settings'), async (req, res) => {
    const ip = str(req.query.ip, 60).split('/')[0];
    if (!config.geoipUrl) throw new HttpError(503, 'Geolocation is not configured (GEOIP_URL).');
    if (!net.isIP(ip)) throw new HttpError(400, 'Invalid IP address.');
    try {
      const r = await (await fetch(config.geoipUrl.replace('{ip}', encodeURIComponent(ip)), { signal: AbortSignal.timeout(5000) })).json();
      res.json({ country: str(r.country_name || r.country, 80), region: str(r.region || r.regionName, 80), city: str(r.city, 80), note: 'Approximate. Not an exact address or GPS position.' });
    } catch { throw new HttpError(502, 'The geolocation service did not respond.'); }
  });
};
