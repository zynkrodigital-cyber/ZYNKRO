'use strict';
/* Server-side recovery: set a new password for any administrator (requires access to this machine). */
const { ask, run } = require('./_cli');
const sec = require('../src/lib/security');
const V = require('../src/lib/validate');
const accounts = require('../src/services/accounts');
const { audit } = require('../src/services/core');
run(async (db) => {
  const email = V.email(process.env.ADMIN_EMAIL || await ask('Administrator email: '));
  const admin = await db.get('SELECT id FROM admins WHERE email = ?', email);
  if (!admin) throw new Error('No administrator with that email.');
  const password = V.password(process.env.ADMIN_PASSWORD || await ask('New password: ', true));
  await db.run("UPDATE admins SET password_hash = ?, status = 'active' WHERE id = ?", await sec.hashPassword(password), admin.id);
  await accounts.revokeAccess(db, 'admin', admin.id);
  await audit(db, null, 'password.reset_from_server', { entity: 'admin', entityId: admin.id });
  console.log('Password updated. All sessions for that account were signed out.');
});
