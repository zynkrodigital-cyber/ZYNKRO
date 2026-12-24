'use strict';
const express = require('express');
const { page } = require('../../views/layout');
const { HttpError, password, str } = require('../../lib/validate');
const { MODULES, levelOf, effective } = require('../../services/permissions');
const { audit } = require('../../services/core');
const accounts = require('../../services/accounts');
const sec = require('../../lib/security');

module.exports = (ctx) => {
  const { app, db } = ctx;
  app.get('/admin', (req, res) => {
    if (!req.admin) return res.redirect('/admin/login');
    res.set('Cache-Control', 'no-store').send(page({ title: 'ZYNKRO Admin', css: ['admin'], head: '<meta name="robots" content="noindex">',
      body: '<div id="app"><p class="loading">Loading…</p></div>',
      js: ['/assets/icons.js', 'shared/qr', 'shared/code128', 'admin/ui', 'admin/views', 'admin/studio', 'admin/main'] }));
  });

  const api = express.Router();
  app.use('/api/admin', api);
  api.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!req.admin) return next(new HttpError(401, 'Please sign in again.'));
    next();
  });
  /* Backend enforcement of module permissions. level: 1 view, 2 edit, 3 delete. */
  const need = (module, level = 1) => (req, res, next) => (levelOf(req.admin, module) >= level ? next() : next(new HttpError(403, 'You do not have permission to do that.')));
  const h = { ctx, api, need, chiefOnly: (req, res, next) => (req.admin.is_chief ? next() : next(new HttpError(403, 'Only the Chief Admin can do that.'))) };

  api.get('/me', (req, res) => {
    const { id, email, name, is_chief: chief } = req.admin;
    res.json({ admin: { id, email, name, chief: !!chief }, permissions: effective(req.admin), modules: MODULES, csrf: req.csrf });
  });
  api.post('/logout', async (req, res) => { await audit(db, req, 'admin.logout'); await ctx.endSession(req, res, 'admin'); res.json({ ok: true }); });
  api.post('/password', async (req, res) => {
    if (!ctx.limit('apw:' + req.admin.id, 10, 900e3)) throw new HttpError(429, 'Too many attempts.');
    const row = await db.get('SELECT password_hash FROM admins WHERE id = ?', req.admin.id);
    if (!(await sec.verifyPassword(str(req.body.current, 200), row.password_hash))) throw new HttpError(400, 'Current password is incorrect.');
    password(req.body.password);
    await db.run('UPDATE admins SET password_hash = ? WHERE id = ?', await sec.hashPassword(req.body.password), req.admin.id);
    await accounts.revokeAccess(db, 'admin', req.admin.id);
    await ctx.startSession(res, 'admin', req.admin.id, req);
    await audit(db, req, 'password.changed');
    res.json({ ok: true });
  });

  require('./businesses')(h);
  require('./cards')(h);
  require('./sales')(h);
  require('./people')(h);
  require('./system')(h);
};
