'use strict';
/* Profile component catalogue. The admin UI builds its forms from these definitions. */
const { str, httpUrl, phone, isEmail, HttpError } = require('../lib/validate');
const { encrypt } = require('../lib/security');

const url = (key = 'url', label = 'URL') => ({ key, label, type: 'url' });
const TYPES = {
  whatsapp: { label: 'WhatsApp', icon: 'whatsapp', color: '#25D366', fields: [{ key: 'number', label: 'WhatsApp number with country code', type: 'phone' }, { key: 'message', label: 'Prefilled message (optional)', type: 'text' }] },
  phone: { label: 'Call', icon: 'phone', color: '#2f7bff', fields: [{ key: 'number', label: 'Phone number', type: 'phone' }] },
  phones: { label: 'Phone numbers', icon: 'contacts', color: '#2f7bff', fields: [{ key: 'items', label: 'One per line: Label | number', type: 'list', cols: ['name', 'phone'] }] },
  email: { label: 'Email', icon: 'email', color: '#f59e0b', fields: [{ key: 'email', label: 'Email address', type: 'email' }, { key: 'subject', label: 'Subject (optional)', type: 'text' }] },
  address: { label: 'Address', icon: 'address', color: '#ef4444', fields: [{ key: 'address', label: 'Address', type: 'textarea' }] },
  maps: { label: 'Directions', icon: 'directions', color: '#34a853', fields: [{ key: 'destination', label: 'Destination (place name or address)', type: 'text' }, url('url', 'Or a Google Maps link')] },
  google_reviews: { label: 'Google Reviews', icon: 'google', color: '#ffffff', fields: [url('url', 'Google review link')] },
  website: { label: 'Website', icon: 'website', color: '#38bdf8', fields: [url()] },
  instagram: { label: 'Instagram', icon: 'instagram', color: '#e1306c', fields: [url('url', 'Instagram profile URL')] },
  facebook: { label: 'Facebook', icon: 'facebook', color: '#1877f2', fields: [url('url', 'Facebook page URL')] },
  youtube: { label: 'YouTube', icon: 'youtube', color: '#ff0000', fields: [url('url', 'Channel URL')] },
  linkedin: { label: 'LinkedIn', icon: 'linkedin', color: '#0a66c2', fields: [url('url', 'Profile or page URL')] },
  social: { label: 'More social', icon: 'share', color: '#8b5cf6', fields: [{ key: 'items', label: 'One per line: Name | URL', type: 'list', cols: ['name', 'url'] }] },
  media: { label: 'Photos & videos', icon: 'photos', color: '#a855f7', fields: [{ key: 'ids', label: 'Uploaded photos and videos', type: 'gallery' }] },
  gallery: { label: 'Gallery', icon: 'gallery', color: '#ec4899', fields: [url('url', 'Gallery link')] },
  products: { label: 'Products & services', icon: 'products', color: '#14b8a6', fields: [{ key: 'items', label: 'One per line: Name | price | description', type: 'list', cols: ['name', 'text', 'text'] }] },
  menu: { label: 'Menu', icon: 'menu', color: '#f97316', fields: [url('url', 'Menu link (optional)'), { key: 'items', label: 'Or one per line: Item | price | description', type: 'list', cols: ['name', 'text', 'text'] }] },
  custom_link: { label: 'Link', icon: 'link', color: '#6366f1', fields: [url()] },
  hours: { label: 'Opening hours', icon: 'hours', color: '#eab308', fields: [{ key: 'items', label: 'One per line: Day | hours', type: 'list', cols: ['name', 'text'] }] },
  wifi: { label: 'Wi-Fi', icon: 'wifi', color: '#06b6d4', fields: [{ key: 'ssid', label: 'Network name (SSID)', type: 'text' }, { key: 'security', label: 'Security', type: 'select', options: ['WPA', 'WEP', 'nopass'] }, { key: 'password', label: 'Password (leave blank to keep the saved one)', type: 'password' }, { key: 'hidden', label: 'Hidden network', type: 'checkbox' }] },
  sudoku: { label: 'Play Sudoku', icon: 'sudoku', color: '#8b5cf6', fields: [] },
  custom: { label: 'Custom section', icon: 'custom', color: '#64748b', fields: [{ key: 'text', label: 'Text', type: 'textarea' }, url('url', 'Button link (optional)')] },
};
const LAYOUTS = ['tile', 'row', 'icon'];

function parseList(value, cols) {
  const rows = Array.isArray(value) ? value : String(value || '').split(/\r?\n/).filter((l) => l.trim()).map((l) => l.split('|'));
  return rows.slice(0, 100).map((row, i) => cols.map((kind, c) => {
    const raw = str(row[c], 500);
    const out = !raw ? '' : kind === 'url' ? httpUrl(raw) : kind === 'phone' ? phone(raw) : raw;
    const required = c === 0 || kind === 'url' || kind === 'phone';
    if (out === null || (required && !out)) throw new HttpError(400, `Line ${i + 1} is incomplete or invalid.`);
    return out;
  }));
}

function sanitize(type, input, previous, secret) {
  const def = TYPES[type];
  if (!def) throw new HttpError(400, 'Unknown component type.');
  const out = {};
  for (const f of def.fields) {
    const v = input?.[f.key];
    const bad = (msg) => { throw new HttpError(400, `${f.label}: ${msg}`, { [f.key]: msg }); };
    if (f.type === 'url') { out[f.key] = httpUrl(v); if (out[f.key] === null) bad('enter a valid http(s) address.'); }
    else if (f.type === 'phone') { out[f.key] = phone(v); if (out[f.key] === null) bad('enter a valid phone number.'); }
    else if (f.type === 'email') { out[f.key] = str(v, 254); if (out[f.key] && !isEmail(out[f.key])) bad('enter a valid email address.'); }
    else if (f.type === 'list') out[f.key] = parseList(v, f.cols);
    else if (f.type === 'gallery') out[f.key] = (Array.isArray(v) ? v : []).filter((x) => /^[a-f0-9-]{36}$/.test(x)).slice(0, 60);
    else if (f.type === 'checkbox') out[f.key] = v === true || v === 'true' || v === 'on';
    else if (f.type === 'select') out[f.key] = f.options.includes(v) ? v : f.options[0];
    else if (f.type === 'password') out[f.key] = typeof v === 'string' && v ? encrypt(secret, v.slice(0, 63)) : previous?.[f.key] || '';
    else out[f.key] = str(v, f.type === 'textarea' ? 2000 : 200);
  }
  if (type === 'wifi' && out.security === 'nopass') out.password = '';
  return out;
}

/* A component with missing information is never rendered publicly. */
function isConfigured(type, d) {
  switch (type) {
    case 'sudoku': return true;
    case 'whatsapp': case 'phone': return !!d.number;
    case 'email': return !!d.email;
    case 'address': return !!d.address;
    case 'maps': return !!(d.destination || d.url);
    case 'phones': case 'social': case 'products': case 'hours': return !!d.items?.length;
    case 'menu': return !!(d.url || d.items?.length);
    case 'media': return !!d.ids?.length;
    case 'wifi': return !!d.ssid && (d.security === 'nopass' || !!d.password);
    case 'custom': return !!(d.text || d.url);
    default: return !!d.url;
  }
}

function linkFor(type, d) {
  const digits = (s) => String(s).replace(/[^\d+]/g, '');
  switch (type) {
    case 'whatsapp': return `https://wa.me/${digits(d.number).replace('+', '')}${d.message ? `?text=${encodeURIComponent(d.message)}` : ''}`;
    case 'phone': return `tel:${digits(d.number)}`;
    case 'email': return `mailto:${encodeURIComponent(d.email).replace('%40', '@')}${d.subject ? `?subject=${encodeURIComponent(d.subject)}` : ''}`;
    case 'maps': return d.url || `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(d.destination)}`;
    case 'address': case 'phones': case 'social': case 'products': case 'hours': case 'media': case 'wifi': case 'sudoku': return null;
    case 'menu': return d.items?.length ? null : d.url;
    case 'custom': return d.text ? null : d.url;
    default: return d.url;
  }
}
module.exports = { TYPES, LAYOUTS, sanitize, isConfigured, linkFor };
