'use strict';
class HttpError extends Error {
  constructor(status, message, fields) { super(message); this.status = status; this.fields = fields; }
}
const str = (v, max = 200) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim().slice(0, max) : '');
const isEmail = (v) => /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]{2,}$/.test(v) && v.length <= 254;
function email(v) {
  const s = str(v, 254).toLowerCase();
  if (!isEmail(s)) throw new HttpError(400, 'Enter a valid email address.', { email: 'Enter a valid email address.' });
  return s;
}
/* Only absolute http(s) URLs: blocks javascript:, data:, relative and protocol-relative targets. */
function httpUrl(v) {
  let s = str(v, 2000);
  if (!s) return '';
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s) && /^[\w-]+(\.[\w-]+)+([/?#]|$)/.test(s)) s = 'https://' + s;
  try {
    const u = new URL(s);
    if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password) return null;
    return u.href;
  } catch { return null; }
}
function phone(v) {
  const s = str(v, 30);
  if (!s) return '';
  const digits = s.replace(/[^\d]/g, '');
  return /^\+?[\d\s()-]+$/.test(s) && digits.length >= 6 && digits.length <= 15 ? s : null;
}
function password(v) {
  const s = typeof v === 'string' ? v : '';
  if (s.length < 10 || s.length > 200 || !/[A-Za-z]/.test(s) || !/\d/.test(s))
    throw new HttpError(400, 'Password needs at least 10 characters, with letters and numbers.', { password: 'At least 10 characters, with letters and numbers.' });
  return s;
}
const oneOf = (v, list, label = 'value') => { if (!list.includes(v)) throw new HttpError(400, `Invalid ${label}.`); return v; };
function date(v, fallback) {
  const s = str(v, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s))) return s;
  return fallback;
}
module.exports = { HttpError, str, isEmail, email, httpUrl, phone, password, oneOf, date };
