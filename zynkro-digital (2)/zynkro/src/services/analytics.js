'use strict';
const { id, hmac } = require('../lib/security');

const BOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp\/|telegram|headlesschrome|curl|wget|python-requests|monitor|lighthouse|^$/i;

/* Records a successful profile request. It does not prove that a physical tap or scan happened. */
async function record(db, config, req, { businessId, cardId = null, source }) {
  const ua = req.get('user-agent') || '';
  if (req.method !== 'GET' || BOT.test(ua) || /prefetch|prerender/i.test(req.get('sec-purpose') || req.get('purpose') || '')) return false;
  const ts = new Date().toISOString();
  // Rotates monthly; no raw IP address is stored.
  const visitor = hmac(config.secret, `${ts.slice(0, 7)}|${req.clientIp}|${ua}`).slice(0, 24);
  const since = new Date(Date.now() - config.dedupeSeconds * 1000).toISOString();
  return db.tx(async (t) => {
    const dup = await t.get('SELECT 1 AS x FROM visits WHERE visitor = ? AND business_id = ? AND source = ? AND ts > ?', visitor, businessId, source, since);
    if (dup) return false;
    const seen = await t.get('SELECT 1 AS x FROM visits WHERE visitor = ? AND business_id = ?', visitor, businessId);
    await t.run('INSERT INTO visits (id, ts, day, business_id, card_id, source, visitor, is_repeat) VALUES (?,?,?,?,?,?,?,?)',
      id(), ts, ts.slice(0, 10), businessId, cardId, source, visitor, seen ? 1 : 0);
    return true;
  });
}

const weekOf = (day) => { const d = new Date(day + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); };

async function report(db, { from, to, businessId, cardId, source, group = 'day' }) {
  const where = ['day >= ?', 'day <= ?'], args = [from, to];
  if (businessId) { where.push('business_id = ?'); args.push(businessId); }
  if (cardId) { where.push('card_id = ?'); args.push(cardId); }
  if (source) { where.push('source = ?'); args.push(source); }
  const w = where.join(' AND ');
  const totals = await db.get(`SELECT COUNT(*) AS views,
    COALESCE(SUM(CASE WHEN source='nfc' THEN 1 ELSE 0 END),0) AS nfc,
    COALESCE(SUM(CASE WHEN source='qr' THEN 1 ELSE 0 END),0) AS qr,
    COUNT(DISTINCT visitor) AS unique_visitors, COALESCE(SUM(is_repeat),0) AS repeat_visits FROM visits WHERE ${w}`, ...args);
  const daily = await db.all(`SELECT day, source, COUNT(*) AS n FROM visits WHERE ${w} GROUP BY day, source ORDER BY day`, ...args);
  const bucket = group === 'week' ? weekOf : group === 'month' ? (d) => d.slice(0, 7) : (d) => d;
  const series = new Map();
  // include empty days so charts do not hide gaps
  for (let d = new Date(from + 'T00:00:00Z'), i = 0; d.toISOString().slice(0, 10) <= to && i < 1100; d.setUTCDate(d.getUTCDate() + 1), i++) {
    const k = bucket(d.toISOString().slice(0, 10));
    if (!series.has(k)) series.set(k, { label: k, nfc: 0, qr: 0, profile: 0 });
  }
  for (const r of daily) { const row = series.get(bucket(r.day)); if (row) row[r.source] += r.n; }
  const byBusiness = await db.all(`SELECT b.name AS name, COUNT(*) AS n FROM visits v JOIN businesses b ON b.id = v.business_id WHERE ${w} GROUP BY b.id, b.name ORDER BY n DESC LIMIT 15`, ...args);
  const byCard = await db.all(`SELECT c.code AS name, COUNT(*) AS n FROM visits v JOIN cards c ON c.id = v.card_id WHERE ${w} GROUP BY c.code ORDER BY n DESC LIMIT 15`, ...args);
  const sw = ["status = 'completed'", 'sold_on >= ?', 'sold_on <= ?'], sa = [from, to];
  if (businessId) { sw.push('business_id = ?'); sa.push(businessId); }
  if (cardId) { sw.push('card_id = ?'); sa.push(cardId); }
  const sales = await db.get(`SELECT COUNT(*) AS count, COALESCE(SUM(amount_paise),0) AS revenue_paise FROM sales WHERE ${sw.join(' AND ')}`, ...sa);
  return { totals, series: [...series.values()], byBusiness, byCard, sales };
}
module.exports = { record, report, BOT };
