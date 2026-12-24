'use strict';
const { getSetting } = require('../services/core');
const { icon } = require('../lib/icons');

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
const raw = (s) => new Raw(String(s));
/* Tagged template that escapes every interpolation unless wrapped in raw() / nested html. */
function html(strings, ...values) {
  const out = (v) => (v instanceof Raw ? v.s : Array.isArray(v) ? v.map(out).join('') : v === false || v === null || v === undefined ? '' : esc(v));
  return raw(strings.reduce((a, s, i) => a + s + (i < values.length ? out(values[i]) : ''), ''));
}

const NAV = [['home', '/', 'Home'], ['solutions', '/solutions', 'Solutions'], ['how', '/how-it-works', 'How It Works'],
  ['network', '/network', 'Business Network'], ['about', '/about', 'About'], ['ceo', '/about-ceo', 'About CEO'], ['contact', '/contact', 'Contact']];
/* Visibility: anything not explicitly switched off is on. Home is always available. */
const visible = (vis, group, key) => (group === 'pages' && key === 'home') || vis?.[group]?.[key] !== false;

const logoMark = raw(`<svg class="zmark" viewBox="0 0 48 48" aria-hidden="true"><defs><linearGradient id="zm" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff"/><stop offset=".5" stop-color="#9aa6bd"/><stop offset="1" stop-color="#e8edf7"/></linearGradient><linearGradient id="zn" x1="0" x2="1"><stop offset="0" stop-color="#2f7bff"/><stop offset="1" stop-color="#8b5cf6"/></linearGradient></defs><rect x="1.5" y="1.5" width="45" height="45" rx="11" fill="#070b18" stroke="url(#zn)" stroke-width="2"/><path d="M12 12h24v5L20 31h16v5H12v-5l16-14H12z" fill="url(#zm)"/></svg>`);

function page({ title, head = '', body, css = ['site'], js = [], bodyClass = '', description = '' }) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${esc(title)}</title>${description ? `<meta name="description" content="${esc(description)}">` : ''}
<meta name="theme-color" content="#050816"><link rel="icon" href="/img/favicon.svg" type="image/svg+xml">
${css.map((c) => `<link rel="stylesheet" href="/css/${c}.css">`).join('')}${head}</head>
<body class="${esc(bodyClass)}">${body}${js.map((s) => `<script src="${s.startsWith('/') ? s : `/js/${s}.js`}" defer></script>`).join('')}</body></html>`;
}

async function sitePage(ctx, req, res, { title, current, content, js = [], status = 200 }) {
  const site = await getSetting(ctx.db, 'site'), vis = await getSetting(ctx.db, 'visibility');
  const ceo = await getSetting(ctx.db, 'ceo');
  const nav = NAV.filter(([k]) => visible(vis, 'pages', k) && (k !== 'ceo' || ceo.published));
  const brand = html`<a class="brand" href="/">${site.logoId ? html`<img src="/media/${site.logoId}" alt="">` : logoMark}<span>${site.brandName}<small>${site.tagline}</small></span></a>`;
  const socials = ['instagram', 'facebook', 'youtube', 'linkedin'].filter((k) => site[k]);
  const body = html`<header class="top">${brand}
    <button class="burger" aria-label="Menu" aria-expanded="false" aria-controls="nav">☰</button>
    <nav id="nav">${nav.map(([k, href, label]) => html`<a href="${href}" class="${k === current ? 'on' : ''}">${label}</a>`)}
    <a class="btn small ghost" href="${req.customer ? '/account' : '/login'}">${req.customer ? 'My account' : 'Sign in'}</a></nav></header>
    ${req.impersonator ? html`<div class="imp" role="alert"><span>Impersonation: <b>${req.impersonator.name}</b> is viewing the account of <b>${req.customer.name}</b>. Reason: ${req.impersonator.reason}</span>
    <form method="post" action="/impersonation/exit"><input type="hidden" name="_csrf" value="${req.csrf}"><button class="btn small">Exit view</button></form></div>` : ''}
    <main>${content}</main>
    <footer><div>${brand}<p>NFC and QR business identity, digital profiles, websites and automation.</p></div>
    <div><h4>Explore</h4>${nav.map(([, href, label]) => html`<a href="${href}">${label}</a>`)}</div>
    <div><h4>Contact</h4>${site.contactEmail ? html`<a href="mailto:${site.contactEmail}">${site.contactEmail}</a>` : ''}
    ${site.contactPhone ? html`<a href="tel:${site.contactPhone.replace(/[^\d+]/g, '')}">${site.contactPhone}</a>` : ''}
    ${site.address ? html`<p>${site.address}</p>` : ''}
    ${visible(vis, 'sections', 'footer.social') && socials.length ? html`<p class="socials">${socials.map((k) => html`<a href="${site[k]}" rel="noopener noreferrer" target="_blank" aria-label="${k}" class="s-${k}">${raw(icon(ctx.config.root, k))}</a>`)}</p>` : ''}</div>
    <p class="copy">© ${new Date().getFullYear()} ${site.brandName}</p></footer>`;
  const theme = `<style>:root{--accent:${esc(site.accent)};--accent2:${esc(site.accent2)}}</style>`;
  res.status(status).send(page({ title: title ? `${title} · ${site.title}` : site.title, head: theme, body: body.s, js: ['site', ...js],
    description: 'NFC and QR smart business cards and digital profiles by ZYNKRO DIGITAL.' }));
}

/* Standalone notice used for errors and unassigned cards. Never includes business data. */
function message(ctx, req, res, status, title, text) {
  res.status(status).send(page({ title: `${title} · ZYNKRO DIGITAL`, body: html`<main class="notice">${logoMark}<h1>${title}</h1><p>${text}</p><a class="btn" href="/">Go to ZYNKRO DIGITAL</a></main>`.s }));
}
module.exports = { html, raw, esc, page, sitePage, message, visible, logoMark, NAV };
