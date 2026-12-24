'use strict';
const { html, raw, page, message, visible } = require('../views/layout');
const { getSetting } = require('../services/core');
const { TYPES, isConfigured, linkFor } = require('../services/components');
const analytics = require('../services/analytics');
const { decrypt } = require('../lib/security');
const { icon, CATEGORIES } = require('../lib/icons');
const QR = require('../../public/js/shared/qr');

const PRESETS = {
  midnight: { bg: '#050816', surface: '#111a33', text: '#eef2ff', accent: '#2f7bff', accent2: '#8b5cf6' },
  graphite: { bg: '#0d0f12', surface: '#1b1f26', text: '#f5f5f5', accent: '#22d3ee', accent2: '#3b82f6' },
  ivory: { bg: '#f7f5ef', surface: '#ffffff', text: '#17202f', accent: '#1d4ed8', accent2: '#7c3aed' },
  forest: { bg: '#08130f', surface: '#112a20', text: '#effdf5', accent: '#10b981', accent2: '#84cc16' },
  rose: { bg: '#fff5f6', surface: '#ffffff', text: '#2b1720', accent: '#e11d48', accent2: '#f97316' },
};
const HEX = /^#[0-9a-f]{6}$/i;
function themeOf(business, defaults) {
  const t = { ...defaults, ...JSON.parse(business.theme || '{}') };
  const colors = { ...PRESETS[PRESETS[t.preset] ? t.preset : 'midnight'] };
  for (const k of Object.keys(colors)) if (HEX.test(t[k] || '')) colors[k] = t[k];
  return { ...colors, buttonStyle: ['rounded', 'pill', 'square', 'outline'].includes(t.buttonStyle) ? t.buttonStyle : 'rounded',
    header: ['centered', 'left', 'cover'].includes(t.header) ? t.header : 'centered' };
}

async function visibleComponents(db, businessId) {
  const vis = await getSetting(db, 'visibility');
  const rows = await db.all('SELECT * FROM components WHERE business_id = ? AND enabled = 1 ORDER BY position, id', businessId);
  return { vis, list: rows.map((r) => ({ ...r, data: JSON.parse(r.data) })).filter((c) => TYPES[c.type] && visible(vis, 'components', c.type) && isConfigured(c.type, c.data)) };
}

module.exports = (ctx) => {
  const { app, db, config, limit } = ctx;
  const ic = (n) => raw(icon(config.root, n));
  const ext = raw('target="_blank" rel="noopener noreferrer"');
  const table = (items, f) => html`<ul class="list">${items.map(f)}</ul>`;

  function panel(c, business) {
    const d = c.data;
    switch (c.type) {
      case 'address': return html`<p class="pre">${d.address}</p><a class="action" ${ext} href="${linkFor('maps', { destination: d.address })}">Open in Google Maps</a>`;
      case 'phones': return table(d.items, ([label, num]) => html`<li><span>${label}</span><a href="tel:${num.replace(/[^\d+]/g, '')}">${num}</a></li>`);
      case 'social': return table(d.items, ([name, url]) => html`<li><a ${ext} href="${url}">${name}</a></li>`);
      case 'hours': return table(d.items, ([day, hours]) => html`<li><span>${day}</span><b>${hours}</b></li>`);
      case 'products': case 'menu': return html`${table(d.items, ([n, price, text]) => html`<li><span><b>${n}</b><small>${text}</small></span><b>${price}</b></li>`)}${d.url && c.type === 'menu' ? html`<a class="action" ${ext} href="${d.url}">Open full menu</a>` : ''}`;
      case 'media': return html`<div class="media">${d.items.map((m) => (m.mime.startsWith('video/') ? html`<video controls preload="metadata" src="/media/${m.id}"></video>` : html`<img loading="lazy" src="/media/${m.id}" alt="${business.name} photo">`))}</div>`;
      case 'custom': return html`<p class="pre">${d.text}</p>${d.url ? html`<a class="action" ${ext} href="${d.url}">Open link</a>` : ''}`;
      case 'wifi': return html`<div class="wifi" data-slug="${business.slug}" data-id="${c.id}"><p>Network: <b>${d.ssid}</b></p><button class="action" data-wifi>Show Wi-Fi QR and password</button><div class="wifi-out" aria-live="polite"></div>
        <p class="hint">A web page cannot join a network for you. Scan the code with another device's camera, or open your Wi-Fi settings, choose <b>${d.ssid}</b> and enter the password.</p></div>`;
      case 'sudoku': return html`<div id="sudoku"></div>`;
      default: return '';
    }
  }

  async function render(req, res, business, source, cardId) {
    const defaults = await getSetting(db, 'profileDefaults');
    const theme = themeOf(business, defaults);
    const { vis, list } = await visibleComponents(db, business.id);
    for (const c of list.filter((x) => x.type === 'media')) {
      c.data.items = [];
      for (const mid of c.data.ids) { const m = await db.get('SELECT id, mime FROM media WHERE id = ?', mid); if (m) c.data.items.push(m); }
    }
    const items = list.filter((c) => c.type !== 'media' || c.data.items.length);
    await analytics.record(db, config, req, { businessId: business.id, cardId, source });
    const tile = (c) => {
      const def = TYPES[c.type], href = linkFor(c.type, c.data), label = c.title || (c.type === 'custom_link' ? 'Link' : def.label);
      const inner = html`<span class="badge-ic t-${c.type}">${ic(def.icon)}</span><span class="label">${label}</span>`;
      const cls = `item ${c.layout} k-${c.type}`;
      if (!href) return html`<button class="${cls}" data-sheet="s-${c.id}">${inner}</button>`;
      return html`<a class="${cls}" href="${href}" ${/^https?:/.test(href) ? ext : ''}>${inner}</a>`;
    };
    const sheets = items.filter((c) => !linkFor(c.type, c.data));
    const category = business.category.toLowerCase().replace(/[^a-z]/g, '');
    const logo = business.logo_id ? html`<img class="logo" src="/media/${business.logo_id}" alt="${business.name} logo">`
      : html`<span class="logo fallback">${CATEGORIES.includes(category) ? ic(category) : business.name.slice(0, 1).toUpperCase()}</span>`;
    const body = html`<main class="app head-${theme.header} btn-${theme.buttonStyle}">
      <header>${business.cover_id ? html`<img class="cover" src="/media/${business.cover_id}" alt="">` : html`<div class="cover plain"></div>`}
        ${logo}<h1>${business.name}${business.badge ? html` <span class="verified" title="${business.badge}">${ic('verified')}<small>${business.badge}</small></span>` : ''}</h1>
        ${business.category ? html`<p class="cat">${business.category}</p>` : ''}${business.description ? html`<p class="desc">${business.description}</p>` : ''}</header>
      <nav class="tiles">${items.map(tile)}</nav>
      ${items.length ? '' : html`<p class="desc">More details coming soon.</p>`}
      ${visible(vis, 'sections', 'profile.promo') ? html`<a class="promo" href="/">Powered by ZYNKRO DIGITAL</a>` : ''}</main>
      ${sheets.map((c) => html`<dialog id="s-${c.id}" class="sheet ${c.type}"><div class="sheet-head"><h2>${c.title || TYPES[c.type].label}</h2><button data-close aria-label="Close">✕</button></div>${panel(c, business)}</dialog>`)}`;
    const hasSudoku = items.some((c) => c.type === 'sudoku');
    res.set('Cache-Control', 'no-store').send(page({
      title: business.name, description: business.description, css: ['profile'],
      head: `<style>:root{--bg:${theme.bg};--surface:${theme.surface};--text:${theme.text};--accent:${theme.accent};--accent2:${theme.accent2}}</style>`,
      body: body.s, js: hasSudoku ? ['shared/sudoku', 'sudoku-ui', 'profile'] : ['profile'],
    }));
  }

  const live = (where, value) => db.get(`SELECT * FROM businesses WHERE ${where} = ? AND status = 'active' AND published = 1`, value);

  app.get('/b/:slug', async (req, res, next) => {
    const b = await live('slug', req.params.slug.toLowerCase());
    if (!b) return next();
    await render(req, res, b, 'profile', null);
  });

  for (const [prefix, source] of [['n', 'nfc'], ['q', 'qr']]) {
    app.get(`/${prefix}/:code`, async (req, res) => {
      const card = await db.get('SELECT * FROM cards WHERE code = ?', req.params.code.toUpperCase());
      res.set('Cache-Control', 'no-store');
      if (!card) return message(ctx, req, res, 404, 'Card not recognised', 'This card ID does not exist.');
      if (card.status !== 'active') return message(ctx, req, res, 200, 'Card not active', 'This card is currently not active. Please contact ZYNKRO DIGITAL.');
      const b = card.business_id && await live('id', card.business_id);
      if (!b) return message(ctx, req, res, 200, 'Card not yet set up', 'This ZYNKRO card is not linked to a published profile. Contact ZYNKRO DIGITAL to activate it.');
      await render(req, res, b, source, card.id);
    });
  }

  /* The Wi-Fi password is only sent when a visitor asks for it, never in the page source. */
  app.post('/b/:slug/wifi/:componentId', async (req, res) => {
    if (!limit('wifi:' + req.clientIp, 20, 600e3)) return res.status(429).json({ error: 'Please wait a moment and try again.' });
    const b = await live('slug', req.params.slug);
    const c = b && (await visibleComponents(db, b.id)).list.find((x) => x.id === req.params.componentId && x.type === 'wifi');
    if (!c) return res.status(404).json({ error: 'Not available' });
    const password = c.data.password ? decrypt(config.secret, c.data.password) : '';
    if (c.data.security !== 'nopass' && !password) return res.status(503).json({ error: 'The saved password could not be read.' });
    res.set('Cache-Control', 'no-store').json({ ssid: c.data.ssid, password, svg: QR.svg(QR.wifiPayload({ ...c.data, password })) });
  });
};
module.exports.PRESETS = PRESETS;
