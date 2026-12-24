'use strict';
/* Audit log, settings, e-mail delivery and card/business helpers. */
const { id } = require('../lib/security');
const mailer = require('../lib/mailer');
const now = () => new Date().toISOString();

const CRITICAL = /^(admin\.|auth\.|password\.|permission|impersonation|customer\.(delete|status|reset)|sale\.|ip\.|settings\.|log\.)/;

async function audit(db, req, action, { entity = '', entityId = '', details = '', actor } = {}) {
  const who = actor || (req?.admin ? { type: 'admin', id: req.admin.id, name: req.admin.name }
    : req?.customer ? { type: 'customer', id: req.customer.id, name: req.customer.name }
    : { type: 'system', id: null, name: 'System' });
  let name = who.name;
  if (req?.impersonator) name = `${req.impersonator.name} (viewing as ${who.name})`;
  await db.run(`INSERT INTO activity_logs (id, ts, actor_type, actor_id, actor_name, action, entity, entity_id, details, ip, critical)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`, id(), now(), who.type, who.id, name, action, entity, String(entityId),
    String(details).slice(0, 500), req?.clientIp || '', CRITICAL.test(action) ? 1 : 0);
}

const DEFAULT_SETTINGS = {
  site: {
    title: 'ZYNKRO DIGITAL', brandName: 'ZYNKRO DIGITAL', tagline: 'BUILD • AUTOMATE • GROW', logoId: '',
    accent: '#2f7bff', accent2: '#8b5cf6',
    contactEmail: '', contactPhone: '', whatsapp: '', address: '',
    instagram: '', facebook: '', youtube: '', linkedin: '',
  },
  profileDefaults: { preset: 'midnight', buttonStyle: 'rounded', header: 'centered' },
  cardDefaults: { size: 'landscape' },
  visibility: {},
  ceo: { name: '', photoId: '', biography: '', education: '', experience: '', achievements: '', vision: '', mission: '', additional: '', published: false },
};
async function getSetting(db, name) {
  const row = await db.get('SELECT value FROM settings WHERE name = ?', name);
  const base = DEFAULT_SETTINGS[name] || {};
  return row ? { ...base, ...JSON.parse(row.value) } : { ...base };
}
async function setSetting(db, name, value) {
  await db.run(`INSERT INTO settings (name, value) VALUES (?, ?)
    ON CONFLICT (name) DO UPDATE SET value = excluded.value`, name, JSON.stringify(value));
}

/* Returns the real delivery outcome; never reports success without an accepted message. */
async function deliver(db, config, { to, subject, text }) {
  let status = 'sent', error = '';
  if (!config.smtp) { status = 'not_configured'; error = 'SMTP_HOST is not set in the environment.'; }
  else {
    try { await mailer.send(config.smtp, { to, subject, text }); }
    catch (e) { status = 'failed'; error = e.message; }
  }
  await db.run('INSERT INTO email_log (id, recipient, subject, status, error, created_at) VALUES (?,?,?,?,?,?)', id(), to, subject, status, error, now());
  return { status, error };
}
module.exports = { audit, getSetting, setSetting, deliver, now, DEFAULT_SETTINGS };
