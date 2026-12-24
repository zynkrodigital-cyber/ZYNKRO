'use strict';
const { HttpError, str, email, password, oneOf, phone } = require('../../lib/validate');
const sec = require('../../lib/security');
const { audit, now } = require('../../services/core');
const { sanitizePermissions } = require('../../services/permissions');
const accounts = require('../../services/accounts');

const STATUSES = ['active', 'inactive', 'suspended'];
module.exports = ({ ctx, api, need, chiefOnly }) => {
  const { db, config } = ctx;
  const emailTaken = (e) => { if (/unique|duplicate/i.test(e.message)) throw new HttpError(409, 'That email address is already in use.'); throw e; };

  /* ---------- customers (password hashes are never selected) ---------- */
  const customer = async (cid) => {
    const c = await db.get('SELECT id, email, name, phone, status, created_at, last_login_at FROM customers WHERE id = ?', cid);
    if (!c) throw new HttpError(404, 'Customer not found.');
    return c;
  };
  api.get('/customers', need('customers'), async (req, res) => {
    const q = str(req.query.q, 80).toLowerCase(), status = str(req.query.status, 20), per = 25, pg = Math.max(1, +req.query.page || 1);
    let where = '1=1'; const args = [];
    if (q) { where += ' AND (LOWER(name) LIKE ? OR email LIKE ?)'; args.push(`%${q}%`, `%${q}%`); }
    if (status) { where += ' AND status = ?'; args.push(status); }
    const total = (await db.get(`SELECT COUNT(*) AS n FROM customers WHERE ${where}`, ...args)).n;
    const rows = await db.all(`SELECT id, email, name, phone, status, created_at, last_login_at FROM customers WHERE ${where} ORDER BY created_at DESC LIMIT ${per} OFFSET ${(pg - 1) * per}`, ...args);
    res.json({ rows, total, page: pg, per });
  });
  api.post('/customers', need('customers', 2), async (req, res) => {
    const name = str(req.body.name, 100), mail = email(req.body.email), cid = sec.id();
    if (name.length < 2) throw new HttpError(400, 'Name is required.');
    if (req.body.phone && phone(req.body.phone) === null) throw new HttpError(400, 'Invalid phone number.');
    password(req.body.password);
    await db.run('INSERT INTO customers (id, email, name, phone, password_hash, created_at) VALUES (?,?,?,?,?,?)', cid, mail, name, str(req.body.phone, 30), await sec.hashPassword(req.body.password), now()).catch(emailTaken);
    await audit(db, req, 'customer.created', { entity: 'customer', entityId: cid, details: mail });
    res.status(201).json({ id: cid });
  });
  api.post('/customers/:id/status', need('customers', 2), async (req, res) => {
    const c = await customer(req.params.id), status = oneOf(req.body.status, STATUSES, 'status');
    await db.run('UPDATE customers SET status = ? WHERE id = ?', status, c.id);
    if (status !== 'active') await accounts.revokeAccess(db, 'customer', c.id);
    await audit(db, req, 'customer.status_changed', { entity: 'customer', entityId: c.id, details: status });
    res.json({ ok: true });
  });
  api.delete('/customers/:id', need('customers', 3), async (req, res) => {
    const c = await customer(req.params.id);
    await db.tx(async (t) => {
      await t.run("DELETE FROM sessions WHERE kind = 'customer' AND user_id = ?", c.id);
      await t.run("DELETE FROM reset_tokens WHERE kind = 'customer' AND user_id = ?", c.id);
      await t.run('DELETE FROM oauth_identities WHERE customer_id = ?', c.id);
      await t.run('DELETE FROM customers WHERE id = ?', c.id);
    });
    await audit(db, req, 'customer.deleted', { entity: 'customer', entityId: c.id, details: c.email });
    res.json({ ok: true });
  });
  /* mode "email" sends the link; mode "link" returns it once to the administrator. */
  async function reset(req, res, kind, user) {
    if (user.status !== 'active') throw new HttpError(409, 'Activate the account first.');
    if (req.body.mode === 'link') {
      const link = await accounts.createResetLink(db, config, kind, user.id);
      await audit(db, req, 'password.reset_link_generated', { entity: kind, entityId: user.id });
      return res.json({ link, expiresInMinutes: 60 });
    }
    const delivery = await accounts.emailReset(db, config, kind, user);
    await audit(db, req, 'password.reset_email', { entity: kind, entityId: user.id, details: delivery.status });
    res.json({ delivery });
  }
  api.post('/customers/:id/reset', need('customers', 2), async (req, res) => reset(req, res, 'customer', await customer(req.params.id)));
  api.post('/customers/:id/impersonate', need('customers', 2), async (req, res) => {
    const c = await customer(req.params.id), reason = str(req.body.reason, 200);
    if (reason.length < 5) throw new HttpError(400, 'Give a reason for accessing this account.');
    if (c.status !== 'active') throw new HttpError(409, 'Only active accounts can be viewed.');
    await ctx.endSession(req, res, 'customer');
    await ctx.startSession(res, 'customer', c.id, req, { impersonatorId: req.admin.id, reason });
    await audit(db, req, 'impersonation.started', { entity: 'customer', entityId: c.id, details: reason });
    res.json({ url: '/account' });
  });

  /* ---------- administrators ---------- */
  const admin = async (aid) => {
    const a = await db.get('SELECT id, email, name, is_chief, status, permissions FROM admins WHERE id = ?', aid);
    if (!a) throw new HttpError(404, 'Administrator not found.');
    return a;
  };
  api.get('/admins', need('admins'), async (req, res) => {
    const rows = await db.all('SELECT id, email, name, is_chief, status, permissions, created_at, last_login_at FROM admins ORDER BY is_chief DESC, name');
    res.json({ rows: rows.map((r) => ({ ...r, permissions: JSON.parse(r.permissions) })) });
  });
  // Writing to administrator accounts is reserved to the Chief Admin to prevent privilege escalation.
  api.post('/admins', chiefOnly, async (req, res) => {
    const name = str(req.body.name, 100), mail = email(req.body.email), aid = sec.id();
    if (name.length < 2) throw new HttpError(400, 'Name is required.');
    password(req.body.password);
    await db.run('INSERT INTO admins (id, email, name, password_hash, permissions, created_at) VALUES (?,?,?,?,?,?)', aid, mail, name,
      await sec.hashPassword(req.body.password), JSON.stringify(sanitizePermissions(req.body.permissions)), now()).catch(emailTaken);
    await audit(db, req, 'admin.created', { entity: 'admin', entityId: aid, details: mail });
    res.status(201).json({ id: aid });
  });
  api.put('/admins/:id', chiefOnly, async (req, res) => {
    const a = await admin(req.params.id), name = str(req.body.name ?? a.name, 100), mail = a.is_chief || req.body.email === undefined ? a.email : email(req.body.email);
    if (name.length < 2) throw new HttpError(400, 'Name is required.');
    const perms = a.is_chief || req.body.permissions === undefined ? a.permissions : JSON.stringify(sanitizePermissions(req.body.permissions));
    await db.run('UPDATE admins SET name = ?, email = ?, permissions = ? WHERE id = ?', name, mail, perms, a.id).catch(emailTaken);
    await audit(db, req, perms !== a.permissions ? 'permission.changed' : 'admin.updated', { entity: 'admin', entityId: a.id, details: name });
    res.json({ ok: true });
  });
  api.post('/admins/:id/status', chiefOnly, async (req, res) => {
    const a = await admin(req.params.id), status = oneOf(req.body.status, STATUSES, 'status');
    if (a.is_chief) throw new HttpError(403, 'The Chief Admin cannot be deactivated or suspended.');
    await db.run('UPDATE admins SET status = ? WHERE id = ?', status, a.id);
    if (status !== 'active') await accounts.revokeAccess(db, 'admin', a.id);
    await audit(db, req, 'admin.status_changed', { entity: 'admin', entityId: a.id, details: status });
    res.json({ ok: true });
  });
  api.delete('/admins/:id', chiefOnly, async (req, res) => {
    const a = await admin(req.params.id);
    if (a.is_chief) throw new HttpError(403, 'The Chief Admin cannot be deleted.');
    await accounts.revokeAccess(db, 'admin', a.id);
    await db.run('DELETE FROM admins WHERE id = ? AND is_chief = 0', a.id);
    await audit(db, req, 'admin.deleted', { entity: 'admin', entityId: a.id, details: a.email });
    res.json({ ok: true });
  });
  api.post('/admins/:id/reset', chiefOnly, async (req, res) => {
    const a = await admin(req.params.id);
    if (req.body.revoke) { await accounts.revokeAccess(db, 'admin', a.id, { sessions: false }); await audit(db, req, 'password.tokens_revoked', { entity: 'admin', entityId: a.id }); return res.json({ ok: true }); }
    await reset(req, res, 'admin', a);
  });
};
