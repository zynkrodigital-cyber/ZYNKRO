'use strict';
const express = require('express');
const { HttpError, str, httpUrl, oneOf } = require('../../lib/validate');
const { id } = require('../../lib/security');
const { audit, now } = require('../../services/core');
const { TYPES, LAYOUTS, sanitize, isConfigured } = require('../../services/components');
const { levelOf } = require('../../services/permissions');
const { CATEGORIES } = require('../../lib/icons');
const { PRESETS } = require('../profile');

const slugify = (s) => s.toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_-]+/g, '-').slice(0, 60);
const MEDIA_ID = /^[a-f0-9-]{36}$/;

module.exports = ({ ctx, api, need }) => {
  const { db, config, store } = ctx;
  const find = async (bid) => {
    const b = await db.get('SELECT * FROM businesses WHERE id = ?', bid);
    if (!b) throw new HttpError(404, 'Business not found.');
    return b;
  };
  const publicComponent = (c) => {
    const data = JSON.parse(c.data);
    const configured = isConfigured(c.type, data);
    if (c.type === 'wifi') { data.hasPassword = !!data.password; data.password = ''; } // never sent back
    return { ...c, data, configured };
  };

  async function fields(body, current) {
    const name = str(body.name ?? current?.name, 120);
    if (name.length < 2) throw new HttpError(400, 'Business name is required.', { name: 'Required' });
    let slug = slugify(str(body.slug, 60) || current?.slug || name) || 'business';
    for (let n = 2, base = slug; await db.get('SELECT 1 AS x FROM businesses WHERE slug = ? AND id <> ?', slug, current?.id || ''); n++) slug = `${base}-${n}`;
    const t = body.theme !== undefined ? body.theme || {} : JSON.parse(current?.theme || '{}');
    const theme = {};
    if (PRESETS[t.preset]) theme.preset = t.preset;
    if (['rounded', 'pill', 'square', 'outline'].includes(t.buttonStyle)) theme.buttonStyle = t.buttonStyle;
    if (['centered', 'left', 'cover'].includes(t.header)) theme.header = t.header;
    for (const k of ['bg', 'surface', 'text', 'accent', 'accent2']) if (/^#[0-9a-f]{6}$/i.test(t[k] || '')) theme[k] = t[k];
    const media = (key) => { const v = body[key] === undefined ? current?.[key] : body[key]; return v && MEDIA_ID.test(v) ? v : null; };
    const pick = (k, max) => str(body[k] ?? current?.[k], max);
    return { name, slug, category: pick('category', 60), location: pick('location', 80), description: pick('description', 500), badge: pick('badge', 40),
      logo_id: media('logo_id'), cover_id: media('cover_id'), theme: JSON.stringify(theme) };
  }

  api.get('/catalog', (req, res) => res.json({ types: TYPES, layouts: LAYOUTS, presets: PRESETS, categories: CATEGORIES }));

  api.get('/businesses', need('businesses'), async (req, res) => {
    const q = str(req.query.q, 80).toLowerCase(), status = str(req.query.status, 20), per = 20, pg = Math.max(1, +req.query.page || 1);
    let where = '1=1'; const args = [];
    if (q) { where += ' AND (LOWER(name) LIKE ? OR slug LIKE ? OR LOWER(category) LIKE ?)'; args.push(`%${q}%`, `%${q}%`, `%${q}%`); }
    if (status) { where += ' AND status = ?'; args.push(status); }
    const total = (await db.get(`SELECT COUNT(*) AS n FROM businesses WHERE ${where}`, ...args)).n;
    const rows = await db.all(`SELECT id, name, slug, category, location, status, published, logo_id, created_at,
      (SELECT COUNT(*) FROM cards c WHERE c.business_id = businesses.id) AS cards FROM businesses WHERE ${where} ORDER BY created_at DESC LIMIT ${per} OFFSET ${(pg - 1) * per}`, ...args);
    res.json({ rows, total, page: pg, per });
  });

  api.post('/businesses', need('businesses', 2), async (req, res) => {
    const f = await fields(req.body, null), bid = id();
    await db.run(`INSERT INTO businesses (id, slug, name, category, location, description, badge, logo_id, cover_id, theme, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`, bid, f.slug, f.name, f.category, f.location, f.description, f.badge, f.logo_id, f.cover_id, f.theme, now(), now());
    await audit(db, req, 'business.created', { entity: 'business', entityId: bid, details: f.name });
    res.status(201).json({ id: bid, slug: f.slug });
  });

  api.get('/businesses/:id', need('businesses'), async (req, res) => {
    const b = await find(req.params.id);
    const components = (await db.all('SELECT * FROM components WHERE business_id = ? ORDER BY position, id', b.id)).map(publicComponent);
    const cards = await db.all('SELECT id, code, status FROM cards WHERE business_id = ? ORDER BY code', b.id);
    const history = await db.all('SELECT c.code, a.assigned_at, a.unassigned_at, a.assigned_by FROM card_assignments a JOIN cards c ON c.id = a.card_id WHERE a.business_id = ? ORDER BY a.assigned_at DESC', b.id);
    res.json({ business: { ...b, theme: JSON.parse(b.theme) }, components, cards, history, publicUrl: `${config.baseUrl}/b/${b.slug}` });
  });

  api.put('/businesses/:id', need('businesses', 2), async (req, res) => {
    const b = await find(req.params.id), f = await fields(req.body, b);
    await db.run(`UPDATE businesses SET slug=?, name=?, category=?, location=?, description=?, badge=?, logo_id=?, cover_id=?, theme=?, updated_at=? WHERE id=?`,
      f.slug, f.name, f.category, f.location, f.description, f.badge, f.logo_id, f.cover_id, f.theme, now(), b.id);
    for (const k of ['logo_id', 'cover_id']) if (b[k] && b[k] !== f[k]) await store.remove(b[k]);
    await audit(db, req, 'business.updated', { entity: 'business', entityId: b.id, details: f.name });
    res.json({ ok: true, slug: f.slug });
  });

  api.post('/businesses/:id/state', need('businesses', 2), async (req, res) => {
    const b = await find(req.params.id);
    const status = req.body.status === undefined ? b.status : oneOf(req.body.status, ['active', 'inactive', 'suspended'], 'status');
    const published = req.body.published === undefined ? b.published : req.body.published ? 1 : 0;
    await db.run('UPDATE businesses SET status = ?, published = ?, updated_at = ? WHERE id = ?', status, published, now(), b.id);
    await audit(db, req, 'business.state_changed', { entity: 'business', entityId: b.id, details: `status=${status} published=${published}` });
    res.json({ ok: true });
  });

  /* ---------- profile components ---------- */
  const findComponent = async (cid) => {
    const c = await db.get('SELECT * FROM components WHERE id = ?', cid);
    if (!c) throw new HttpError(404, 'Component not found.');
    return c;
  };
  api.post('/businesses/:id/components', need('businesses', 2), async (req, res) => {
    const b = await find(req.params.id), type = str(req.body.type, 30);
    const data = sanitize(type, req.body.data || {}, null, config.secret), cid = id();
    const max = (await db.get('SELECT COALESCE(MAX(position), 0) AS p FROM components WHERE business_id = ?', b.id)).p;
    await db.run('INSERT INTO components (id, business_id, type, title, enabled, position, layout, data) VALUES (?,?,?,?,?,?,?,?)',
      cid, b.id, type, str(req.body.title, 60), req.body.enabled === false ? 0 : 1, max + 1, LAYOUTS.includes(req.body.layout) ? req.body.layout : 'tile', JSON.stringify(data));
    await audit(db, req, 'business.component_added', { entity: 'business', entityId: b.id, details: type });
    res.status(201).json({ id: cid });
  });
  api.put('/components/:cid', need('businesses', 2), async (req, res) => {
    const c = await findComponent(req.params.cid), prev = JSON.parse(c.data);
    const data = req.body.data === undefined ? prev : sanitize(c.type, req.body.data, prev, config.secret);
    await db.run('UPDATE components SET title=?, enabled=?, layout=?, data=? WHERE id=?', req.body.title === undefined ? c.title : str(req.body.title, 60),
      req.body.enabled === undefined ? c.enabled : req.body.enabled ? 1 : 0, LAYOUTS.includes(req.body.layout) ? req.body.layout : c.layout, JSON.stringify(data), c.id);
    if (c.type === 'media') for (const m of prev.ids || []) if (!data.ids.includes(m)) await store.remove(m);
    await audit(db, req, 'business.component_updated', { entity: 'business', entityId: c.business_id, details: c.type });
    res.json({ ok: true });
  });
  api.delete('/components/:cid', need('businesses', 3), async (req, res) => {
    const c = await findComponent(req.params.cid);
    await db.run('DELETE FROM components WHERE id = ?', c.id);
    if (c.type === 'media') for (const m of JSON.parse(c.data).ids || []) await store.remove(m);
    await audit(db, req, 'business.component_removed', { entity: 'business', entityId: c.business_id, details: c.type });
    res.json({ ok: true });
  });
  api.post('/businesses/:id/components/order', need('businesses', 2), async (req, res) => {
    const b = await find(req.params.id), ids = Array.isArray(req.body.ids) ? req.body.ids.slice(0, 200) : [];
    await db.tx(async (t) => { for (let i = 0; i < ids.length; i++) await t.run('UPDATE components SET position = ? WHERE id = ? AND business_id = ?', i + 1, String(ids[i]), b.id); });
    res.json({ ok: true });
  });

  /* ---------- uploads: raw file body ---------- */
  const SCOPES = { business: 'businesses', design: 'design', settings: 'settings', ceo: 'ceo' };
  api.post('/uploads', (req, res, next) => {
    const module = SCOPES[req.query.scope];
    if (!module || levelOf(req.admin, module) < 2) return next(new HttpError(403, 'You do not have permission to upload here.'));
    next();
  }, express.raw({ type: () => true, limit: config.maxVideo }), async (req, res) => {
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw new HttpError(400, 'Choose a file to upload.');
    const bid = req.query.scope === 'business' ? (await find(str(req.query.businessId, 40))).id : null;
    const out = await store.save(req.body, { businessId: bid, name: str(req.query.name, 120), videoAllowed: req.query.scope === 'business' && req.query.video === '1' });
    await audit(db, req, 'media.uploaded', { entity: 'media', entityId: out.id });
    res.status(201).json(out);
  });
};
