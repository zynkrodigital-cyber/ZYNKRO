'use strict';
/* Creates the single Chief Admin. */
const { ask, run } = require('./_cli');
const sec = require('../src/lib/security');
const V = require('../src/lib/validate');
run(async (db) => {
  if (await db.get('SELECT 1 AS x FROM admins WHERE is_chief = 1')) return process.argv.includes('--if-missing') ? undefined : console.log('A Chief Admin already exists. Use: npm run reset-admin');
  const email = V.email(process.env.ADMIN_EMAIL || await ask('Chief Admin email: '));
  const name = V.str(process.env.ADMIN_NAME || await ask('Display name: '), 100);
  if (name.length < 2) throw new Error('A name is required.');
  const password = V.password(process.env.ADMIN_PASSWORD || await ask('Password (10+ characters, letters and numbers): ', true));
  await db.run('INSERT INTO admins (id, email, name, password_hash, is_chief, created_at) VALUES (?,?,?,?,1,?)', sec.id(), email, name, await sec.hashPassword(password), new Date().toISOString());
  console.log('Chief Admin created. Sign in at /admin/login');
});
