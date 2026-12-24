'use strict';
const { HttpError, str, oneOf } = require('../../lib/validate');
const { id } = require('../../lib/security');
const { audit, now, getSetting } = require('../../services/core');
const QR = require('../../../public/js/shared/qr');

module.exports = ({ ctx, api, need }) => {
  const { db, config } = ctx;
  const urls = (code) => ({ nfcUrl: `${config.baseUrl}/n/${code}`, qrUrl: `${config.baseUrl}/q/${code}` });
  const findCard = async (t, cid) => {
    const c = await t.get('SELECT * FROM cards WHERE id = ?', cid);
    if (!c) throw new HttpError(404, 'Card not found.');
    return c;
  };
  const release = (t, cardId) => t.run('UPDATE card_assignments SET unassigned_at = ? WHERE card_id = ? AND unassigned_at IS NULL', now(), cardId);
  const attach = async (t, card, businessId, by) => {
    if (!(await t.get('SELECT 1 AS x FROM businesses WHERE id = ?', businessId))) throw new HttpError(400, 'Business not found.');
    await release(t, card.id);
    await t.run('UPDATE cards SET business_id = ? WHERE id = ?', businessId, card.id);
    await t.run('INSERT INTO card_assignments (id, card_id, business_id, assigned_at, assigned_by) VALUES (?,?,?,?,?)', id(), card.id, businessId, now(), by);
  };

  api.get('/cards', need('cards'), async (req, res) => {
    const q = str(req.query.q, 80).toLowerCase(), filter = str(req.query.filter, 20), per = 25, pg = Math.max(1, +req.query.page || 1);
    let where = '1=1'; const args = [];
    if (q) { where += ' AND (LOWER(c.code) LIKE ? OR LOWER(b.name) LIKE ?)'; args.push(`%${q}%`, `%${q}%`); }
    if (filter === 'assigned') where += ' AND c.business_id IS NOT NULL';
    if (filter === 'unassigned') where += ' AND c.business_id IS NULL';
    if (['active', 'inactive', 'suspended'].includes(filter)) { where += ' AND c.status = ?'; args.push(filter); }
    const from = 'FROM cards c LEFT JOIN businesses b ON b.id = c.business_id';
    const total = (await db.get(`SELECT COUNT(*) AS n ${from} WHERE ${where}`, ...args)).n;
    const rows = await db.all(`SELECT c.id, c.code, c.status, c.business_id, c.created_at, b.name AS business_name,
      (SELECT COUNT(*) FROM sales s WHERE s.card_id = c.id AND s.status = 'completed') AS sold ${from} WHERE ${where} ORDER BY c.code LIMIT ${per} OFFSET ${(pg - 1) * per}`, ...args);
    const businesses = await db.all('SELECT id, name FROM businesses ORDER BY name');
    res.json({ rows: rows.map((r) => ({ ...r, ...urls(r.code) })), total, page: pg, per, businesses });
  });

  api.post('/cards', need('cards', 2), async (req, res) => {
    const count = Math.min(500, Math.max(1, parseInt(req.body.count, 10) || 1)), businessId = str(req.body.businessId, 40);
    const codes = await db.tx(async (t) => {
      // The counter only moves forward, so an ID is never issued twice.
      await t.run("UPDATE counters SET value = value + ? WHERE name = 'card'", count);
      const end = (await t.get("SELECT value FROM counters WHERE name = 'card'")).value;
      const out = [];
      for (let n = end - count + 1; n <= end; n++) {
        const card = { id: id(), code: `ZYN-${String(n).padStart(4, '0')}` };
        await t.run('INSERT INTO cards (id, code, created_at) VALUES (?,?,?)', card.id, card.code, now());
        if (businessId) await attach(t, card, businessId, req.admin.name);
        out.push(card.code);
      }
      return out;
    });
    await audit(db, req, 'card.created', { entity: 'card', details: codes.length > 1 ? `${codes[0]} to ${codes.at(-1)}` : codes[0] });
    res.status(201).json({ codes });
  });

  api.get('/cards/:id', need('cards'), async (req, res) => {
    const c = await findCard(db, req.params.id);
    const business = c.business_id ? await db.get('SELECT id, name, slug, status, published FROM businesses WHERE id = ?', c.business_id) : null;
    const history = await db.all('SELECT b.name, a.assigned_at, a.unassigned_at, a.assigned_by FROM card_assignments a JOIN businesses b ON b.id = a.business_id WHERE a.card_id = ? ORDER BY a.assigned_at DESC', c.id);
    const analytics = await db.all('SELECT source, COUNT(*) AS n, COUNT(DISTINCT visitor) AS visitors FROM visits WHERE card_id = ? GROUP BY source', c.id);
    res.json({ card: { ...c, ...urls(c.code) }, business, history, analytics });
  });

  api.post('/cards/:id/assign', need('cards', 2), async (req, res) => {
    const businessId = str(req.body.businessId, 40);
    const { card, previous } = await db.tx(async (t) => {
      const card = await findCard(t, req.params.id);
      if (card.business_id === businessId) throw new HttpError(409, 'The card is already assigned to this business.');
      await attach(t, card, businessId, req.admin.name);
      return { card, previous: card.business_id };
    });
    await audit(db, req, previous ? 'card.reassigned' : 'card.assigned', { entity: 'card', entityId: card.id, details: card.code });
    res.json({ ok: true });
  });
  api.post('/cards/:id/unassign', need('cards', 2), async (req, res) => {
    const card = await db.tx(async (t) => {
      const c = await findCard(t, req.params.id);
      await release(t, c.id);
      await t.run('UPDATE cards SET business_id = NULL WHERE id = ?', c.id);
      return c;
    });
    await audit(db, req, 'card.unassigned', { entity: 'card', entityId: card.id, details: card.code });
    res.json({ ok: true });
  });
  api.post('/cards/:id/status', need('cards', 2), async (req, res) => {
    const card = await findCard(db, req.params.id), status = oneOf(req.body.status, ['active', 'inactive', 'suspended'], 'status');
    await db.run('UPDATE cards SET status = ? WHERE id = ?', status, card.id);
    await audit(db, req, 'card.status_changed', { entity: 'card', entityId: card.id, details: `${card.code} ${status}` });
    res.json({ ok: true });
  });

  /* ---------- QR ---------- */
  api.get('/qr/cards', need('qr'), async (req, res) => {
    const rows = await db.all('SELECT c.code, c.status, b.name AS business_name FROM cards c LEFT JOIN businesses b ON b.id = c.business_id ORDER BY c.code');
    res.json({ rows: rows.map((r) => ({ ...r, ...urls(r.code) })), baseUrl: config.baseUrl });
  });
  api.get('/qr/:code.svg', need('qr'), async (req, res) => {
    const card = await db.get('SELECT code FROM cards WHERE code = ?', req.params.code);
    if (!card) throw new HttpError(404, 'Card not found.');
    const source = req.query.source === 'n' ? 'n' : 'q';
    if (req.query.download) res.attachment(`${card.code}-${source === 'q' ? 'qr' : 'nfc'}.svg`);
    res.type('image/svg+xml').send(QR.svg(`${config.baseUrl}/${source}/${card.code}`, { level: 'Q' }));
  });

  /* ---------- design studio ---------- */
  api.get('/design/data', need('design'), async (req, res) => {
    const businesses = await db.all('SELECT id, name, category, logo_id FROM businesses ORDER BY name');
    const cards = await db.all('SELECT code, business_id FROM cards ORDER BY code');
    const { size } = await getSetting(db, 'cardDefaults');
    res.json({ businesses, cards, baseUrl: config.baseUrl, defaultSize: size });
  });
  const designJson = (design) => {
    const text = JSON.stringify(design || {});
    if (!design?.front || !design?.back || !design?.size || text.length > 2_000_000) throw new HttpError(400, 'Invalid or oversized design.');
    return text;
  };
  api.get('/templates', need('design'), async (req, res) => res.json({ rows: await db.all('SELECT id, name, updated_at FROM templates ORDER BY updated_at DESC') }));
  api.get('/templates/:id', need('design'), async (req, res) => {
    const t = await db.get('SELECT * FROM templates WHERE id = ?', req.params.id);
    if (!t) throw new HttpError(404, 'Template not found.');
    res.json({ ...t, design: JSON.parse(t.design) });
  });
  api.post('/templates', need('design', 2), async (req, res) => {
    const tid = id(), name = str(req.body.name, 80) || 'Untitled';
    await db.run('INSERT INTO templates (id, name, design, created_at, updated_at) VALUES (?,?,?,?,?)', tid, name, designJson(req.body.design), now(), now());
    await audit(db, req, 'design.template_created', { entity: 'template', entityId: tid, details: name });
    res.status(201).json({ id: tid });
  });
  api.put('/templates/:id', need('design', 2), async (req, res) => {
    const r = await db.run('UPDATE templates SET name = ?, design = ?, updated_at = ? WHERE id = ?', str(req.body.name, 80) || 'Untitled', designJson(req.body.design), now(), req.params.id);
    if (!r.changes) throw new HttpError(404, 'Template not found.');
    res.json({ ok: true });
  });
  api.post('/templates/:id/duplicate', need('design', 2), async (req, res) => {
    const t = await db.get('SELECT * FROM templates WHERE id = ?', req.params.id);
    if (!t) throw new HttpError(404, 'Template not found.');
    const tid = id();
    await db.run('INSERT INTO templates (id, name, design, created_at, updated_at) VALUES (?,?,?,?,?)', tid, `${t.name} (copy)`.slice(0, 80), t.design, now(), now());
    res.status(201).json({ id: tid });
  });
  api.delete('/templates/:id', need('design', 3), async (req, res) => {
    await db.run('DELETE FROM templates WHERE id = ?', req.params.id);
    await audit(db, req, 'design.template_deleted', { entity: 'template', entityId: req.params.id });
    res.json({ ok: true });
  });
};
