'use strict';
const sec = require('../lib/security');
const { now, deliver } = require('./core');

const TABLE = { admin: 'admins', customer: 'customers' };
async function revokeAccess(db, kind, userId, { sessions = true } = {}) {
  await db.run('UPDATE reset_tokens SET used_at = ? WHERE kind = ? AND user_id = ? AND used_at IS NULL', now(), kind, userId);
  if (sessions) await db.run('DELETE FROM sessions WHERE kind = ? AND user_id = ?', kind, userId);
}
/* A new link revokes earlier ones; only a hash of the token is stored. */
async function createResetLink(db, config, kind, userId) {
  await revokeAccess(db, kind, userId, { sessions: false });
  const token = sec.token();
  await db.run('INSERT INTO reset_tokens (token_hash, kind, user_id, created_at, expires_at) VALUES (?,?,?,?,?)',
    sec.sha256(token), kind, userId, now(), new Date(Date.now() + 3600e3).toISOString());
  return `${config.baseUrl}${kind === 'admin' ? '/admin' : ''}/reset?token=${token}`;
}
async function emailReset(db, config, kind, user) {
  const link = await createResetLink(db, config, kind, user.id);
  return deliver(db, config, { to: user.email, subject: 'Reset your ZYNKRO DIGITAL password',
    text: `Hello ${user.name},\n\nUse this link within 1 hour to set a new password:\n${link}\n\nIf you did not ask for this, ignore this message.` });
}
async function consumeReset(db, kind, token, newPassword) {
  const hash = sec.sha256(String(token || ''));
  const passwordHash = await sec.hashPassword(newPassword);
  return db.tx(async (t) => {
    const used = await t.run('UPDATE reset_tokens SET used_at = ? WHERE token_hash = ? AND kind = ? AND used_at IS NULL AND expires_at > ?', now(), hash, kind, now());
    if (!used.changes) return null;
    const { user_id: userId } = await t.get('SELECT user_id FROM reset_tokens WHERE token_hash = ?', hash);
    await t.run(`UPDATE ${TABLE[kind]} SET password_hash = ? WHERE id = ?`, passwordHash, userId);
    if (kind === 'customer') await t.run('UPDATE customers SET email_verified = 1 WHERE id = ?', userId);
    await t.run('DELETE FROM sessions WHERE kind = ? AND user_id = ?', kind, userId);
    return userId;
  });
}
module.exports = { revokeAccess, createResetLink, emailReset, consumeReset };
