'use strict';
const { HttpError, str, date } = require('../../lib/validate');
const { id } = require('../../lib/security');
const { audit, now } = require('../../services/core');

module.exports = ({ ctx, api, need }) => {
  const { db } = ctx;
  const paise = (v) => {
    const s = String(v ?? '').trim();
    if (!/^\d{1,9}(\.\d{1,2})?$/.test(s)) throw new HttpError(400, 'Enter a valid amount in rupees.', { amount: 'Invalid amount' });
    return Math.round(Number(s) * 100);
  };
  const find = async (t, sid) => {
    const s = await t.get('SELECT * FROM sales WHERE id = ?', sid);
    if (!s) throw new HttpError(404, 'Sale not found.');
    return s;
  };
  async function input(t, body, current) {
    const buyer = str(body.buyer ?? current?.buyer, 120);
    if (!buyer) throw new HttpError(400, 'Buyer name is required.');
    const amount = body.amount === undefined && current ? current.amount_paise : paise(body.amount);
    const cardId = (body.cardId === undefined ? current?.card_id : str(body.cardId, 40)) || null;
    let businessId = (body.businessId === undefined ? current?.business_id : str(body.businessId, 40)) || null;
    if (cardId) {
      const card = await t.get('SELECT id, business_id FROM cards WHERE id = ?', cardId);
      if (!card) throw new HttpError(400, 'Card not found.');
      businessId = businessId || card.business_id;
      if ((!current || current.status === 'completed') && await t.get("SELECT 1 AS x FROM sales WHERE card_id = ? AND status = 'completed' AND id <> ?", cardId, current?.id || ''))
        throw new HttpError(409, 'This card already has a completed sale.');
    }
    if (businessId && !(await t.get('SELECT 1 AS x FROM businesses WHERE id = ?', businessId))) throw new HttpError(400, 'Business not found.');
    return { buyer, amount, cardId, businessId, soldOn: date(body.soldOn, current?.sold_on || now().slice(0, 10)), notes: str(body.notes ?? current?.notes, 500) };
  }

  api.get('/sales', need('sales'), async (req, res) => {
    const q = str(req.query.q, 80).toLowerCase(), status = str(req.query.status, 20), from = date(req.query.from), to = date(req.query.to);
    const per = 25, pg = Math.max(1, +req.query.page || 1);
    let where = '1=1'; const args = [];
    if (q) { where += ' AND (LOWER(s.buyer) LIKE ? OR LOWER(b.name) LIKE ? OR LOWER(c.code) LIKE ?)'; args.push(`%${q}%`, `%${q}%`, `%${q}%`); }
    if (status) { where += ' AND s.status = ?'; args.push(status); }
    if (from) { where += ' AND s.sold_on >= ?'; args.push(from); }
    if (to) { where += ' AND s.sold_on <= ?'; args.push(to); }
    const base = 'FROM sales s LEFT JOIN businesses b ON b.id = s.business_id LEFT JOIN cards c ON c.id = s.card_id';
    const sum = await db.get(`SELECT COUNT(*) AS n, COALESCE(SUM(CASE WHEN s.status='completed' THEN s.amount_paise ELSE 0 END),0) AS revenue,
      COUNT(DISTINCT CASE WHEN s.status='completed' THEN s.card_id END) AS cards ${base} WHERE ${where}`, ...args);
    const rows = await db.all(`SELECT s.*, b.name AS business_name, c.code AS card_code ${base} WHERE ${where} ORDER BY s.sold_on DESC, s.created_at DESC LIMIT ${per} OFFSET ${(pg - 1) * per}`, ...args);
    const options = {
      businesses: await db.all('SELECT id, name FROM businesses ORDER BY name'),
      cards: await db.all('SELECT id, code FROM cards ORDER BY code'),
    };
    res.json({ rows, total: sum.n, page: pg, per, revenuePaise: sum.revenue, soldCards: sum.cards, options });
  });

  api.post('/sales', need('sales', 2), async (req, res) => {
    const sid = await db.tx(async (t) => {
      const f = await input(t, req.body), sid = id();
      await t.run('INSERT INTO sales (id, business_id, card_id, buyer, amount_paise, sold_on, notes, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)',
        sid, f.businessId, f.cardId, f.buyer, f.amount, f.soldOn, f.notes, now(), now());
      return sid;
    });
    await audit(db, req, 'sale.recorded', { entity: 'sale', entityId: sid });
    res.status(201).json({ id: sid });
  });
  api.put('/sales/:id', need('sales', 2), async (req, res) => {
    const before = await db.tx(async (t) => {
      const s = await find(t, req.params.id), f = await input(t, req.body, s);
      await t.run('UPDATE sales SET business_id=?, card_id=?, buyer=?, amount_paise=?, sold_on=?, notes=?, updated_at=? WHERE id=?',
        f.businessId, f.cardId, f.buyer, f.amount, f.soldOn, f.notes, now(), s.id);
      return s;
    });
    await audit(db, req, 'sale.edited', { entity: 'sale', entityId: before.id, details: `previous amount ${before.amount_paise / 100}` });
    res.json({ ok: true });
  });
  api.post('/sales/:id/reverse', need('sales', 2), async (req, res) => {
    const r = await db.run("UPDATE sales SET status = 'reversed', updated_at = ? WHERE id = ? AND status = 'completed'", now(), req.params.id);
    if (!r.changes) throw new HttpError(409, 'Only a completed sale can be reversed.');
    await audit(db, req, 'sale.reversed', { entity: 'sale', entityId: req.params.id, details: str(req.body.reason, 200) });
    res.json({ ok: true });
  });
  api.delete('/sales/:id', need('sales', 3), async (req, res) => {
    if (req.query.confirm !== 'yes') throw new HttpError(400, 'Deletion must be confirmed.');
    const s = await find(db, req.params.id);
    await db.run('DELETE FROM sales WHERE id = ?', s.id);
    await audit(db, req, 'sale.deleted', { entity: 'sale', entityId: s.id, details: `${s.buyer}, ${s.amount_paise / 100}, ${s.status}` });
    res.json({ ok: true });
  });
};
