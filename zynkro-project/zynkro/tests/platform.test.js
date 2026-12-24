'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { start, PASSWORD } = require('./helpers');

let app, admin, chiefId, biz, card;
const api = (c, method, url, opts) => c.request(method, '/api/admin' + url, opts);
const ok = (r, status = 200) => { assert.equal(r.status, status, `${r.status}: ${r.text.slice(0, 300)}`); return r.json; };
const addComponent = async (type, data, extra = {}) => ok(await api(admin, 'POST', `/businesses/${biz.id}/components`, { body: { type, data, ...extra } }), 201).id;

test.before(async () => { app = await start(); ({ c: admin, id: chiefId } = await app.makeAdmin()); });
test.after(async () => app.stop());

test('health check and security headers', async () => {
  const r = await app.client().get('/health');
  assert.equal(ok(r).status, 'ok');
  assert.match(r.headers.get('content-security-policy'), /script-src 'self'/);
  assert.equal(r.headers.get('x-frame-options'), 'DENY');
});

test('CSRF protection and anonymous API access are enforced', async () => {
  assert.equal((await app.client().get('/api/admin/me')).status, 401);
  const noToken = await admin.post('/api/admin/businesses', { body: { name: 'X1' }, csrf: false });
  assert.equal(noToken.status, 403);
  const foreign = await api(admin, 'POST', '/businesses', { body: { name: 'X2' }, headers: { origin: 'https://evil.example' } });
  assert.equal(foreign.status, 403);
});

test('business creation, editing, publishing and directory', async () => {
  biz = ok(await api(admin, 'POST', '/businesses', { body: { name: 'Palm Shop', category: 'Shop', location: 'Kochi' } }), 201);
  assert.equal(biz.slug, 'palm-shop');
  assert.equal(ok(await api(admin, 'POST', '/businesses', { body: { name: 'Palm Shop' } }), 201).slug, 'palm-shop-2');
  const visitor = app.client();
  assert.equal((await visitor.get('/b/palm-shop')).status, 404, 'unpublished profiles are hidden');
  ok(await api(admin, 'PUT', `/businesses/${biz.id}`, { body: { description: '<script>alert(1)</script>' } }));
  ok(await api(admin, 'POST', `/businesses/${biz.id}/state`, { body: { published: true } }));
  const page = await visitor.get('/b/palm-shop');
  assert.equal(page.status, 200);
  assert.ok(!page.text.includes('<script>alert(1)'), 'output is escaped');
  assert.match((await visitor.get('/network?q=palm&location=Kochi&category=Shop')).text, /Palm Shop/);
  assert.match((await visitor.get('/network?q=%25')).text, /No businesses match/);
  ok(await api(admin, 'POST', `/businesses/${biz.id}/state`, { body: { status: 'inactive' } }));
  assert.equal((await visitor.get('/b/palm-shop')).status, 404);
  ok(await api(admin, 'POST', `/businesses/${biz.id}/state`, { body: { status: 'active' } }));
});

test('profile components: visibility, missing data, unsafe URLs, ordering', async () => {
  const wa = await addComponent('whatsapp', { number: '+91 98765 43210' });
  await addComponent('google_reviews', { url: 'https://g.page/r/example/review' });
  const site = await addComponent('website', { url: '' });
  const bad = await api(admin, 'POST', `/businesses/${biz.id}/components`, { body: { type: 'website', data: { url: 'javascript:alert(1)' } } });
  assert.equal(bad.status, 400);
  const v = app.client();
  let page = (await v.get('/b/palm-shop')).text;
  assert.match(page, /https:\/\/wa\.me\/919876543210/);
  assert.match(page, /Google Reviews/);
  assert.ok(!page.includes('k-website'), 'enabled but empty component is not rendered');
  assert.ok(!page.includes('sudoku.js'));
  ok(await api(admin, 'PUT', `/components/${wa}`, { body: { enabled: false } }));
  assert.ok(!(await v.get('/b/palm-shop')).text.includes('wa.me'));
  ok(await api(admin, 'PUT', `/components/${wa}`, { body: { enabled: true } }));
  ok(await api(admin, 'POST', `/businesses/${biz.id}/components/order`, { body: { ids: [site, wa] } }));
  const sud = await addComponent('sudoku', {});
  assert.match((await v.get('/b/palm-shop')).text, /sudoku-ui\.js/);
  ok(await api(admin, 'PUT', `/components/${sud}`, { body: { enabled: false } }));
  assert.ok(!(await v.get('/b/palm-shop')).text.includes('sudoku-ui.js'));
});

test('Wi-Fi: password encrypted, not in page source or admin API, QR on demand', async () => {
  const id = await addComponent('wifi', { ssid: 'Shop;Net', password: 'secret:pass123', security: 'WPA' });
  const row = await app.ctx.db.get('SELECT data FROM components WHERE id = ?', id);
  assert.ok(!row.data.includes('secret:pass123'));
  const detail = await api(admin, 'GET', `/businesses/${biz.id}`);
  assert.ok(!detail.text.includes('secret:pass123'));
  const v = app.client();
  assert.ok(!(await v.get('/b/palm-shop')).text.includes('secret:pass123'));
  const r = ok(await v.post(`/b/palm-shop/wifi/${id}`));
  assert.equal(r.password, 'secret:pass123');
  assert.match(r.svg, /^<svg/);
  const QR = require('../public/js/shared/qr');
  assert.equal(QR.wifiPayload({ ssid: 'Shop;Net', password: 'a:b', security: 'WPA', hidden: true }), 'WIFI:T:WPA;S:Shop\\;Net;P:a\\:b;H:true;;');
  ok(await api(admin, 'PUT', `/components/${id}`, { body: { data: { ssid: 'Shop;Net', password: '', security: 'WPA' } } }));
  assert.equal(ok(await v.post(`/b/palm-shop/wifi/${id}`)).password, 'secret:pass123', 'blank keeps saved password');
});

test('cards: permanent IDs, NFC and QR routing, assignment history and states', async () => {
  const codes = ok(await api(admin, 'POST', '/cards', { body: { count: 3 } }), 201).codes;
  assert.deepEqual(codes, ['ZYN-0001', 'ZYN-0002', 'ZYN-0003']);
  card = (await app.ctx.db.get("SELECT * FROM cards WHERE code = 'ZYN-0001'"));
  const v = app.client();
  assert.match((await v.get('/n/ZYN-0001')).text, /not linked/);
  ok(await api(admin, 'POST', `/cards/${card.id}/assign`, { body: { businessId: biz.id } }));
  assert.match((await v.get('/n/ZYN-0001')).text, /Palm Shop/);
  assert.match((await v.get('/q/zyn-0001')).text, /Palm Shop/);
  ok(await api(admin, 'POST', `/cards/${card.id}/status`, { body: { status: 'suspended' } }));
  const off = (await v.get('/n/ZYN-0001')).text;
  assert.ok(off.includes('not active') && !off.includes('Palm Shop'));
  ok(await api(admin, 'POST', `/cards/${card.id}/status`, { body: { status: 'active' } }));
  const other = ok(await api(admin, 'POST', '/businesses', { body: { name: 'Second Cafe' } }), 201);
  ok(await api(admin, 'POST', `/businesses/${other.id}/state`, { body: { published: true } }));
  ok(await api(admin, 'POST', `/cards/${card.id}/assign`, { body: { businessId: other.id } }));
  assert.match((await v.get('/n/ZYN-0001')).text, /Second Cafe/);
  ok(await api(admin, 'POST', `/cards/${card.id}/unassign`, { body: {} }));
  assert.ok(!(await v.get('/q/ZYN-0001')).text.includes('Second Cafe'));
  const d = ok(await api(admin, 'GET', `/cards/${card.id}`));
  assert.equal(d.history.length, 2);
  assert.ok(d.history.every((h) => h.unassigned_at));
  ok(await api(admin, 'POST', `/cards/${card.id}/assign`, { body: { businessId: biz.id } }));
  assert.equal((await api(admin, 'GET', '/qr/ZYN-0001.svg')).headers.get('content-type').split(';')[0], 'image/svg+xml');
});

test('analytics separates NFC and QR, filters bots and duplicates, stores no IP', async () => {
  await app.ctx.db.run('DELETE FROM visits');
  const a = app.client({ ip: '198.51.100.1' }), b = app.client({ ip: '198.51.100.2' });
  await a.get('/n/ZYN-0001'); await a.get('/n/ZYN-0001'); await a.get('/q/ZYN-0001'); await b.get('/q/ZYN-0001');
  await app.client({ ua: 'Googlebot/2.1' }).get('/n/ZYN-0001');
  await b.get('/b/palm-shop');
  const r = ok(await api(admin, 'GET', '/analytics'));
  assert.deepEqual([r.totals.views, r.totals.nfc, r.totals.qr, r.totals.unique_visitors, r.totals.repeat_visits], [4, 1, 2, 2, 2]);
  assert.equal(ok(await api(admin, 'GET', `/analytics?source=qr&cardId=${card.id}`)).totals.views, 2);
  assert.ok(ok(await api(admin, 'GET', '/analytics?group=month')).series.length >= 1);
  assert.ok(!JSON.stringify(await app.ctx.db.all('SELECT * FROM visits')).includes('198.51.100'));
});

test('sales: record, edit, reverse, delete; revenue and sold cards stay consistent', async () => {
  const sale = ok(await api(admin, 'POST', '/sales', { body: { buyer: 'Palm owner', amount: '499.50', cardId: card.id } }), 201);
  assert.equal((await api(admin, 'POST', '/sales', { body: { buyer: 'Twice', amount: '1', cardId: card.id } })).status, 409);
  assert.equal((await api(admin, 'POST', '/sales', { body: { buyer: 'Bad', amount: '-4' } })).status, 400);
  let m = ok(await api(admin, 'GET', '/overview')).metrics;
  assert.deepEqual([m.revenuePaise, m.soldCards, m.cards, m.assignedCards, m.unassignedCards], [49950, 1, 3, 1, 2]);
  ok(await api(admin, 'PUT', `/sales/${sale.id}`, { body: { amount: '600' } }));
  assert.equal(ok(await api(admin, 'GET', '/sales?q=palm')).revenuePaise, 60000);
  ok(await api(admin, 'POST', `/sales/${sale.id}/reverse`, { body: { reason: 'returned' } }));
  m = ok(await api(admin, 'GET', '/overview')).metrics;
  assert.deepEqual([m.revenuePaise, m.soldCards], [0, 0]);
  assert.equal((await api(admin, 'DELETE', `/sales/${sale.id}`)).status, 400, 'needs confirmation');
  ok(await api(admin, 'DELETE', `/sales/${sale.id}?confirm=yes`));
  assert.equal(ok(await api(admin, 'GET', '/sales')).total, 0);
});

test('customer registration, login, logout; no account enumeration', async () => {
  const c = app.client();
  const form = { name: 'Asha', email: 'asha@example.com', password: PASSWORD };
  const first = await c.post('/register', { form });
  const second = await c.post('/register', { form: { ...form, name: 'Other' } });
  const msg = /Registration received/;
  assert.match(first.text, msg); assert.match(second.text, msg);
  const wrong = await c.post('/login', { form: { email: form.email, password: 'nope-nope-1' } });
  const unknown = await c.post('/login', { form: { email: 'nobody@example.com', password: 'nope-nope-1' } });
  for (const r of [wrong, unknown]) { assert.equal(r.status, 401); assert.match(r.text, /Email or password is incorrect/); }
  assert.equal((await c.post('/login', { form })).status, 303);
  assert.match((await c.get('/account')).text, /Hello, Asha/);
  await c.post('/logout', { form: {} });
  assert.equal((await c.get('/account')).status, 302);
  const stored = await app.ctx.db.get("SELECT password_hash FROM customers WHERE email = 'asha@example.com'");
  assert.match(stored.password_hash, /^scrypt\$/);
});

test('password reset: honest without SMTP, expiring single-use revocable tokens', async () => {
  const c = app.client();
  const r = await c.post('/forgot', { form: { email: 'asha@example.com' } });
  assert.equal(r.status, 503); assert.match(r.text, /No email was sent/);
  const cust = await app.ctx.db.get("SELECT id FROM customers WHERE email = 'asha@example.com'");
  const newLink = async () => new URL(ok(await api(admin, 'POST', `/customers/${cust.id}/reset`, { body: { mode: 'link' } })).link).searchParams.get('token');
  const t1 = await newLink(), t2 = await newLink();
  assert.equal((await c.post('/reset', { form: { token: t1, password: 'Brand-new-pass1' } })).status, 400, 'older link revoked');
  assert.match((await c.post('/reset', { form: { token: t2, password: 'Brand-new-pass1' } })).text, /Password changed/);
  assert.equal((await c.post('/reset', { form: { token: t2, password: 'Another-pass-2' } })).status, 400, 'single use');
  assert.equal((await c.post('/login', { form: { email: 'asha@example.com', password: 'Brand-new-pass1' } })).status, 303);
  const t3 = await newLink();
  await app.ctx.db.run('UPDATE reset_tokens SET expires_at = ?', new Date(Date.now() - 1000).toISOString());
  assert.equal((await c.post('/reset', { form: { token: t3, password: 'Another-pass-2' } })).status, 400, 'expired');
  const mail = ok(await api(admin, 'POST', `/customers/${cust.id}/reset`, { body: { mode: 'email' } }));
  assert.equal(mail.delivery.status, 'not_configured');
});

test('customer administration and impersonation with audit trail', async () => {
  const list = await api(admin, 'GET', '/customers?q=asha');
  assert.equal(ok(list).total, 1);
  assert.ok(!list.text.includes('scrypt'));
  const id = list.json.rows[0].id;
  const c = app.client();
  await c.post('/login', { form: { email: 'asha@example.com', password: 'Brand-new-pass1' } });
  ok(await api(admin, 'POST', `/customers/${id}/status`, { body: { status: 'suspended' } }));
  assert.equal((await c.get('/account')).status, 302, 'sessions revoked');
  assert.equal((await c.post('/login', { form: { email: 'asha@example.com', password: 'Brand-new-pass1' } })).status, 403);
  ok(await api(admin, 'POST', `/customers/${id}/status`, { body: { status: 'active' } }));
  assert.equal((await api(admin, 'POST', `/customers/${id}/impersonate`, { body: { reason: '' } })).status, 400);
  ok(await api(admin, 'POST', `/customers/${id}/impersonate`, { body: { reason: 'Support ticket 12' } }));
  const view = await admin.get('/account');
  assert.match(view.text, /Impersonation/); assert.match(view.text, /Test Chief/); assert.match(view.text, /Exit view/);
  assert.equal((await admin.post('/account/password', { form: { current: 'x', password: 'Hijacked-pass-1' } })).status, 403);
  await admin.post('/account', { form: { name: 'Asha K', phone: '' } });
  await admin.post('/impersonation/exit', { form: {} });
  const actions = (await app.ctx.db.all("SELECT action FROM activity_logs WHERE action LIKE 'impersonation.%' ORDER BY ts")).map((r) => r.action);
  assert.deepEqual(actions, ['impersonation.started', 'impersonation.profile_updated', 'impersonation.ended']);
  ok(await api(admin, 'DELETE', `/customers/${id}`));
});

test('role permissions are enforced by the API; Chief Admin is protected', async () => {
  const created = ok(await api(admin, 'POST', '/admins', { body: { name: 'Limited', email: 'limited@example.com', password: PASSWORD, permissions: { businesses: 1, admins: 3 } } }), 201);
  const c = app.client();
  assert.equal((await c.post('/admin/login', { form: { email: 'limited@example.com', password: PASSWORD } })).status, 303);
  ok(await api(c, 'GET', '/businesses'));
  for (const [method, url, body] of [['POST', '/businesses', { name: 'Nope' }], ['PUT', `/businesses/${biz.id}`, { name: 'Nope' }], ['GET', '/sales'], ['GET', '/settings'], ['GET', '/logs'],
    ['PUT', `/admins/${created.id}`, { permissions: { sales: 3 } }], ['PUT', `/admins/${chiefId}`, { name: 'Pwned' }], ['DELETE', `/admins/${chiefId}`], ['POST', `/admins/${chiefId}/reset`, { mode: 'link' }]]) {
    assert.equal((await api(c, method, url, { body })).status, 403, `${method} ${url}`);
  }
  assert.equal((await api(admin, 'DELETE', `/admins/${chiefId}`)).status, 403);
  assert.equal((await api(admin, 'POST', `/admins/${chiefId}/status`, { body: { status: 'suspended' } })).status, 403);
  ok(await api(admin, 'PUT', `/admins/${chiefId}`, { body: { name: 'Renamed Chief', permissions: {} } }));
  await assert.rejects(app.ctx.db.run("INSERT INTO admins (id,email,name,password_hash,is_chief,created_at) VALUES ('x','x@y.zz','x','x',1,'x')"), 'only one chief');
  ok(await api(admin, 'POST', `/admins/${created.id}/status`, { body: { status: 'suspended' } }));
  assert.equal((await api(c, 'GET', '/businesses')).status, 401);
  ok(await api(admin, 'DELETE', `/admins/${created.id}`));
});

test('enquiries: same-page errors and success, stored and manageable', async () => {
  const v = app.client({ ip: '192.0.2.50' });
  const bad = await v.post('/contact', { form: { name: 'Ravi', email: 'bad', message: 'Keep this text please' } });
  assert.equal(bad.status, 400); assert.match(bad.text, /valid email/); assert.match(bad.text, /Keep this text please/);
  const good = await v.post('/contact', { form: { name: 'Ravi', email: 'ravi@example.com', message: 'I want ten cards' } });
  assert.equal(good.status, 200); assert.match(good.text, /enquiry has been received/);
  const rows = ok(await api(admin, 'GET', '/enquiries?q=ten')).rows;
  assert.equal(rows.length, 1);
  ok(await api(admin, 'PUT', `/enquiries/${rows[0].id}`, { body: { status: 'closed', notes: 'done' } }));
  ok(await api(admin, 'DELETE', `/enquiries/${rows[0].id}`));
});

test('page, section and component visibility; CEO page publishing', async () => {
  const v = app.client();
  ok(await api(admin, 'PUT', '/visibility', { body: { pages: { network: false }, sections: { 'home.benefits': false }, components: { whatsapp: false } } }));
  assert.equal((await v.get('/network')).status, 404);
  const home = (await v.get('/')).text;
  assert.ok(!home.includes('href="/network"') && !home.includes('Why businesses use it'));
  assert.ok(!(await v.get('/b/palm-shop')).text.includes('wa.me'));
  assert.equal(ok(await api(admin, 'GET', `/businesses/${biz.id}`)).components.some((c) => c.type === 'whatsapp'), true, 'content preserved');
  ok(await api(admin, 'PUT', '/visibility', { body: {} }));
  assert.equal((await v.get('/network')).status, 200);
  assert.equal((await v.get('/about-ceo')).status, 404);
  ok(await api(admin, 'PUT', '/ceo', { body: { name: 'Test Person', published: true } }));
  assert.match((await v.get('/about-ceo')).text, /Test Person/);
  for (const p of ['/', '/solutions', '/how-it-works', '/about', '/contact', '/login', '/register', '/forgot', '/admin/login']) assert.equal((await v.get(p)).status, 200, p);
  assert.ok(!(await v.get('/')).text.includes('href="/admin'), 'no public admin link');
});

test('uploads are validated by content and served safely with ranges', async () => {
  const svg = await api(admin, 'POST', `/uploads?scope=business&businessId=${biz.id}`, { raw: '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>' });
  assert.equal(svg.status, 400);
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.alloc(40)]);
  const up = ok(await api(admin, 'POST', `/uploads?scope=business&businessId=${biz.id}`, { raw: png }), 201);
  const got = await app.client().get(up.url);
  assert.equal(got.headers.get('content-type'), 'image/png');
  assert.ok(got.buf.equals(png));
  const part = await app.client().get(up.url, { headers: { range: 'bytes=0-3' } });
  assert.equal(part.status, 206); assert.equal(part.buf.length, 4);
  ok(await api(admin, 'PUT', `/businesses/${biz.id}`, { body: { logo_id: up.id } }));
  ok(await api(admin, 'PUT', `/businesses/${biz.id}`, { body: { logo_id: null } }));
  assert.equal((await app.client().get(up.url)).status, 404, 'removed');
});

test('design templates: save, edit, duplicate, delete', async () => {
  const design = { size: { w: 85.6, h: 54 }, front: { elements: [] }, back: { elements: [] } };
  const t = ok(await api(admin, 'POST', '/templates', { body: { name: 'A', design } }), 201);
  ok(await api(admin, 'PUT', `/templates/${t.id}`, { body: { name: 'B', design } }));
  const d = ok(await api(admin, 'POST', `/templates/${t.id}/duplicate`, { body: {} }), 201);
  assert.equal(ok(await api(admin, 'GET', `/templates/${d.id}`)).name, 'B (copy)');
  ok(await api(admin, 'DELETE', `/templates/${d.id}`));
  assert.equal((await api(admin, 'POST', '/templates', { body: { name: 'bad', design: {} } })).status, 400);
});

test('activity logs: database sorting with pagination, protected records', async () => {
  const p1 = ok(await api(admin, 'GET', '/logs?sort=action&dir=asc'));
  const p2 = ok(await api(admin, 'GET', '/logs?sort=action&dir=asc&page=2'));
  assert.equal(p1.rows.length, 25);
  const actions = [...p1.rows, ...p2.rows].map((r) => r.action);
  assert.deepEqual(actions, [...actions].sort());
  const critical = ok(await api(admin, 'GET', '/logs?q=admin.login')).rows[0];
  assert.equal((await api(admin, 'DELETE', `/logs/${critical.id}`)).status, 403);
  const plain = ok(await api(admin, 'GET', '/logs?q=business.created')).rows[0];
  ok(await api(admin, 'POST', `/logs/${plain.id}/archive`, { body: {} }));
  assert.ok(ok(await api(admin, 'GET', '/logs?archived=1')).rows.some((r) => r.id === plain.id));
  ok(await api(admin, 'DELETE', `/logs/${plain.id}`));
});

test('IP restrictions for IPv4, IPv6 and ranges', async () => {
  assert.equal((await api(admin, 'POST', '/ip-blocks', { body: { ip: '203.0.113.10', reason: 'me' } })).status, 409, 'cannot block yourself');
  assert.equal((await api(admin, 'POST', '/ip-blocks', { body: { ip: 'nonsense', reason: 'x' } })).status, 400);
  ok(await api(admin, 'POST', '/ip-blocks', { body: { ip: '192.0.2.0/24', reason: 'abuse' } }), 201);
  ok(await api(admin, 'POST', '/ip-blocks', { body: { ip: '2001:db8::5', reason: 'abuse' } }), 201);
  assert.equal((await app.client({ ip: '192.0.2.99' }).get('/')).status, 403);
  assert.equal((await app.client({ ip: '2001:db8::5' }).get('/')).status, 403);
  for (const r of ok(await api(admin, 'GET', '/ip-blocks')).rows) ok(await api(admin, 'DELETE', `/ip-blocks/${r.id}`));
  assert.equal((await app.client({ ip: '192.0.2.99' }).get('/')).status, 200);
});

test('settings, status and logout', async () => {
  ok(await api(admin, 'PUT', '/settings', { body: { site: { title: 'ZYNKRO', contactEmail: 'hello@example.com' } } }));
  assert.match((await app.client().get('/')).text, /hello@example\.com/);
  const s = await api(admin, 'GET', '/settings');
  assert.ok(!s.text.includes('test-secret'));
  assert.equal(ok(await api(admin, 'GET', '/status')).database.ok, true);
  ok(await api(admin, 'POST', '/logout', { body: {} }));
  assert.equal((await api(admin, 'GET', '/me')).status, 401);
});

test('login is rate limited', async () => {
  const limited = await start({ RATE_LIMIT_SCALE: '1' });
  try {
    const c = limited.client();
    let last;
    for (let i = 0; i < 10; i++) last = await c.post('/login', { form: { email: 'a@b.co', password: 'wrong-pass-1' } });
    assert.equal(last.status, 429);
  } finally { await limited.stop(); }
});
