'use strict';
const { html, raw, sitePage, visible, page } = require('../views/layout');
const { getSetting, audit, deliver, now } = require('../services/core');
const { id } = require('../lib/security');
const { str, isEmail, phone, HttpError } = require('../lib/validate');
const { icons, icon } = require('../lib/icons');

module.exports = (ctx) => {
  const { app, db, config, store, limit } = ctx;
  const ic = (n) => raw(icon(config.root, n));
  const vis = () => getSetting(db, 'visibility');
  const cards = (list) => html`<div class="grid">${list.map(([i, t, d]) => html`<article class="card">${ic(i)}<h3>${t}</h3><p>${d}</p></article>`)}</div>`;
  const STEPS = [['shop', '1. Create your profile', 'We set up your business profile with only the actions you want: call, WhatsApp, directions, reviews and more.'],
    ['nfc', '2. Get your smart card', 'Each card has a permanent NFC link and QR code with its own card ID.'],
    ['link', '3. Share with a tap or scan', 'Customers open your profile in their browser. No app to install.'],
    ['website', '4. Update any time', 'Change details whenever you like. The printed card and NFC tag stay the same.']];
  const FEATURES = [['contacts', 'One-tap contact', 'Call, WhatsApp, email and map directions.'], ['google', 'Review collection', 'Send customers straight to your review page.'],
    ['menu', 'Menus and catalogues', 'Show products, services, prices and opening hours.'], ['wifi', 'Guest Wi-Fi', 'A Wi-Fi QR code customers can scan to join.'],
    ['share', 'Analytics', 'See NFC visits, QR visits and profile views separately.'], ['sudoku', 'Engagement', 'An optional Sudoku game while customers wait.']];

  const directory = (where = '', args = [], tail = '') => db.all(`SELECT slug, name, category, location, description, logo_id FROM businesses WHERE status = 'active' AND published = 1 ${where} ORDER BY name ${tail}`, ...args);
  const bizCard = (b) => html`<a class="card biz" href="/b/${b.slug}">${b.logo_id ? html`<img src="/media/${b.logo_id}" alt="" loading="lazy">` : html`<span class="initial">${b.name.slice(0, 1).toUpperCase()}</span>`}
    <span><h3>${b.name}</h3><em>${[b.category, b.location].filter(Boolean).join(' · ')}</em><p>${b.description}</p></span></a>`;

  const PAGES = {
    home: async (v) => {
      const on = (k) => visible(v, 'sections', `home.${k}`);
      const contact = visible(v, 'pages', 'contact');
      const preview = on('network') && visible(v, 'pages', 'network') ? await directory('', [], 'LIMIT 3') : [];
      return html`${on('hero') ? html`<section class="hero"><p class="eyebrow">NFC · QR · DIGITAL IDENTITY</p><h1>Your business, <span>one tap away.</span></h1>
        <p>ZYNKRO DIGITAL gives your business a smart card and a mobile profile that you control, with real analytics behind it.</p>
        <p class="actions">${contact ? html`<a class="btn" href="/contact">Get your smart card</a>` : ''}${visible(v, 'pages', 'how') ? html`<a class="btn ghost" href="/how-it-works">See how it works</a>` : ''}</p></section>` : ''}
      ${on('nfc') ? html`<section class="split"><div><h2>NFC and QR smart cards</h2><p>Tap the card on an NFC-capable phone, or scan the QR code with any camera. Both open the same profile, and each is counted separately.</p></div>
        <div class="mock" aria-hidden="true"><b>ZYNKRO</b>${ic('nfc')}<i>Tap or scan</i></div></section>` : ''}
      ${on('how') ? html`<section><h2>How it works</h2>${cards(STEPS)}</section>` : ''}
      ${on('benefits') ? html`<section><h2>Why businesses use it</h2><ul class="ticks"><li>No reprinting when a number or link changes</li><li>Customers reach you without saving anything first</li><li>Know which cards bring visits</li><li>One professional page for every channel</li></ul></section>` : ''}
      ${on('features') ? html`<section><h2>What you can put on your profile</h2>${cards(FEATURES)}</section>` : ''}
      ${preview.length ? html`<section><h2>Business network</h2><div class="grid">${preview.map(bizCard)}</div><p><a href="/network">View all businesses →</a></p></section>` : ''}
      ${on('cta') && contact ? html`<section class="cta"><h2>Ready to build your digital identity?</h2><a class="btn" href="/contact">Talk to us</a></section>` : ''}`;
    },
    solutions: async () => html`<section><h1>Solutions</h1><p class="lead">Technology that helps businesses get found, contacted and remembered.</p>
      ${cards([['nfc', 'NFC smart business cards', 'Tap-to-open cards with permanent links.'], ['link', 'Dynamic QR business cards', 'QR codes whose destination you can change.'],
        ['contacts', 'Digital business profiles', 'Mobile-first pages with your actions and content.'], ['share', 'Customer engagement', 'Reviews, social links, menus, Wi-Fi and more.'],
        ['verified', 'Business analytics', 'NFC, QR and profile view reporting.'], ['website', 'Website development', 'Fast, responsive business websites.'],
        ['custom', 'AI and automation', 'Automate repetitive business tasks.']])}</section>`,
    how: async () => html`<section><h1>How It Works</h1>${cards(STEPS)}<p class="muted">A web page cannot connect a phone to Wi-Fi by itself or prove that a physical tap happened. We count successful page requests and filter obvious duplicates and bots.</p></section>`,
    about: async () => html`<section><h1>About ZYNKRO DIGITAL</h1><p class="lead">BUILD • AUTOMATE • GROW</p>
      <p>ZYNKRO DIGITAL is a technology solutions company providing NFC and QR business cards, digital business profiles, contact sharing, customer engagement, analytics, websites and AI-driven business automation.</p>
      ${cards([['website', 'Build', 'Profiles, cards and websites that represent your business well.'], ['custom', 'Automate', 'Less manual work in everyday customer contact.'], ['share', 'Grow', 'Decisions guided by real visit data.']])}</section>`,
  };

  for (const [key, path] of [['home', '/'], ['solutions', '/solutions'], ['how', '/how-it-works'], ['about', '/about']]) {
    app.get(path, async (req, res, next) => {
      const v = await vis();
      if (!visible(v, 'pages', key)) return next();
      await sitePage(ctx, req, res, { title: key === 'home' ? '' : key === 'how' ? 'How It Works' : key[0].toUpperCase() + key.slice(1), current: key, content: await PAGES[key](v) });
    });
  }

  app.get('/about-ceo', async (req, res, next) => {
    const ceo = await getSetting(db, 'ceo');
    if (!ceo.published || !visible(await vis(), 'pages', 'ceo')) return next();
    const blocks = [['biography', 'Biography'], ['education', 'Education'], ['experience', 'Experience'], ['achievements', 'Achievements'], ['vision', 'Vision'], ['mission', 'Mission'], ['additional', 'More']];
    await sitePage(ctx, req, res, { title: 'About CEO', current: 'ceo', content: html`<section class="ceo">${ceo.photoId ? html`<img src="/media/${ceo.photoId}" alt="${ceo.name}">` : ''}
      <h1>${ceo.name || 'About the CEO'}</h1>${blocks.filter(([k]) => ceo[k]).map(([k, t]) => html`<h2>${t}</h2><p class="pre">${ceo[k]}</p>`)}</section>` });
  });

  app.get('/network', async (req, res, next) => {
    if (!visible(await vis(), 'pages', 'network')) return next();
    const q = str(req.query.q, 80), category = str(req.query.category, 60), location = str(req.query.location, 80);
    const per = 12, pageNo = Math.max(1, parseInt(req.query.page, 10) || 1);
    let where = ''; const args = [];
    if (q) { where += " AND LOWER(name) LIKE ? ESCAPE '\\'"; args.push(`%${q.toLowerCase().replace(/[\\%_]/g, '\\$&')}%`); }
    if (category) { where += ' AND category = ?'; args.push(category); }
    if (location) { where += ' AND location = ?'; args.push(location); }
    const total = (await db.get(`SELECT COUNT(*) AS n FROM businesses WHERE status = 'active' AND published = 1 ${where}`, ...args)).n;
    const list = await directory(where, args, `LIMIT ${per} OFFSET ${(pageNo - 1) * per}`);
    const options = async (col, chosen) => (await db.all(`SELECT DISTINCT ${col} AS v FROM businesses WHERE status='active' AND published=1 AND ${col} <> '' ORDER BY ${col}`)).map((r) => html`<option ${r.v === chosen ? raw('selected') : ''}>${r.v}</option>`);
    const pages = Math.max(1, Math.ceil(total / per));
    const link = (n) => '/network?' + new URLSearchParams({ q, category, location, page: n });
    await sitePage(ctx, req, res, { title: 'Business Network', current: 'network', content: html`<section><h1>Business Network</h1>
      <form class="filters" method="get" action="/network"><input name="q" value="${q}" placeholder="Search by name" aria-label="Search by name">
      <select name="category" aria-label="Category"><option value="">All categories</option>${await options('category', category)}</select>
      <select name="location" aria-label="Location"><option value="">All locations</option>${await options('location', location)}</select><button class="btn">Search</button></form>
      ${list.length ? html`<div class="grid">${list.map(bizCard)}</div>` : html`<p class="empty">No businesses match your search.</p>`}
      ${pages > 1 ? html`<p class="pager">${pageNo > 1 ? html`<a href="${link(pageNo - 1)}">← Previous</a>` : ''}<span>Page ${pageNo} of ${pages}</span>${pageNo < pages ? html`<a href="${link(pageNo + 1)}">Next →</a>` : ''}</p>` : ''}</section>` });
  });

  async function contactPage(req, res, { values = {}, errors = {}, sent = false, status = 200 } = {}) {
    const v = await vis();
    const field = (name, label, type = 'text', required = false) => html`<label>${label}<input type="${type}" name="${name}" value="${values[name] || ''}" ${required ? raw('required') : ''} maxlength="200">${errors[name] ? html`<b class="err">${errors[name]}</b>` : ''}</label>`;
    await sitePage(ctx, req, res, { title: 'Contact', current: 'contact', status, content: html`<section class="narrow"><h1>Contact us</h1>
      ${sent ? html`<p class="ok" role="status">Thank you. Your enquiry has been received.</p>` : ''}
      ${errors.form ? html`<p class="err" role="alert">${errors.form}</p>` : ''}
      ${visible(v, 'sections', 'contact.form') ? html`<form method="post" action="/contact" class="stack"><input type="hidden" name="_csrf" value="${req.csrf}">
      ${field('name', 'Your name', 'text', true)}${field('email', 'Email', 'email', true)}${field('phone', 'Phone (optional)', 'tel')}${field('subject', 'Subject')}
      <label>Message<textarea name="message" rows="6" required maxlength="4000">${values.message || ''}</textarea>${errors.message ? html`<b class="err">${errors.message}</b>` : ''}</label>
      <button class="btn">Send enquiry</button></form>` : html`<p>Use the contact details below to reach us.</p>`}</section>` });
  }
  app.get('/contact', async (req, res, next) => (visible(await vis(), 'pages', 'contact') ? contactPage(req, res) : next()));
  app.post('/contact', async (req, res, next) => {
    const v = await vis();
    if (!visible(v, 'pages', 'contact') || !visible(v, 'sections', 'contact.form')) return next();
    const b = req.body || {};
    const values = { name: str(b.name, 100), email: str(b.email, 254), phone: str(b.phone, 30), subject: str(b.subject, 150), message: str(b.message, 4000) };
    const errors = {};
    if (values.name.length < 2) errors.name = 'Enter your name.';
    if (!isEmail(values.email)) errors.email = 'Enter a valid email address.';
    if (values.phone && phone(values.phone) === null) errors.phone = 'Enter a valid phone number.';
    if (values.message.length < 5) errors.message = 'Tell us a little more.';
    if (Object.keys(errors).length) return contactPage(req, res, { values, errors, status: 400 });
    if (!limit('enquiry:' + req.clientIp, 5, 600e3)) return contactPage(req, res, { values, errors: { form: 'Too many messages in a short time. Please try again later.' }, status: 429 });
    await db.run('INSERT INTO enquiries (id, name, email, phone, subject, message, created_at) VALUES (?,?,?,?,?,?,?)',
      id(), values.name, values.email, values.phone, values.subject, values.message, now());
    await contactPage(req, res, { sent: true });
  });

  app.get('/assets/icons.js', (req, res) => res.type('js').set('Cache-Control', 'public, max-age=3600').send(`window.ICONS=${JSON.stringify(icons(config.root))};`));

  app.get('/media/:id', async (req, res, next) => {
    const m = await store.read(req.params.id);
    if (!m) return next();
    res.set({ 'Content-Type': m.mime, 'Cache-Control': 'public, max-age=86400', 'Content-Security-Policy': "default-src 'none'; sandbox", 'Accept-Ranges': 'bytes' });
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (!range || (!range[1] && !range[2])) return res.send(m.data);
    const size = m.data.length;
    const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    if (start > end || start >= size) return res.status(416).set('Content-Range', `bytes */${size}`).end();
    res.status(206).set('Content-Range', `bytes ${start}-${end}/${size}`).send(m.data.subarray(start, end + 1));
  });
};
