'use strict';
const { html, raw, sitePage, page, logoMark } = require('../views/layout');
const { audit, now } = require('../services/core');
const accounts = require('../services/accounts');
const oauth = require('../services/oauth');
const sec = require('../lib/security');
const V = require('../lib/validate');

module.exports = (ctx) => {
  const { app, db, config, limit } = ctx;
  const hidden = (req) => html`<input type="hidden" name="_csrf" value="${req.csrf}">`;
  const input = (label, name, type = 'text', value = '', extra = 'required') => html`<label>${label}<input type="${type}" name="${name}" value="${value}" ${raw(extra)}></label>`;
  const notes = ({ error, ok }) => html`${error ? html`<p class="err" role="alert">${error}</p>` : ''}${ok ? html`<p class="ok" role="status">${ok}</p>` : ''}`;
  const view = (req, res, title, content, status = 200) => sitePage(ctx, req, res, { title, status, content: html`<section class="narrow">${content}</section>` });

  /* ---------- customers ---------- */
  const oauthButtons = () => {
    const list = Object.values(oauth.providers(config));
    const on = list.filter((p) => p.enabled);
    return html`${on.map((p) => html`<a class="btn ghost wide" href="/auth/oauth/${p.name}">Continue with ${p.label}</a>`)}
      ${!config.production && on.length < 3 ? html`<p class="hint">Developer note (hidden in production): to enable ${list.filter((p) => !p.enabled).map((p) => `${p.label} sign-in set ${p.missing.join(', ')}`).join('; ')} in .env. Callback: ${config.baseUrl}/auth/oauth/&lt;provider&gt;/callback</p>` : ''}`;
  };
  const registerPage = (req, res, o = {}, status) => view(req, res, 'Create account', html`<h1>Create account</h1>${notes(o)}
    <form method="post" action="/register" class="stack">${hidden(req)}${input('Name', 'name', 'text', o.name)}${input('Email', 'email', 'email', o.email)}
    ${input('Password (10+ characters, letters and numbers)', 'password', 'password', '', 'required minlength="10"')}<button class="btn">Register</button></form>
    <p><a href="/login">Already registered? Sign in</a></p>${oauthButtons()}`, status);
  const loginPage = (req, res, o = {}, status) => view(req, res, 'Sign in', html`<h1>Sign in</h1>${notes(o)}
    <form method="post" action="/login" class="stack">${hidden(req)}${input('Email', 'email', 'email', o.email)}${input('Password', 'password', 'password')}<button class="btn">Sign in</button></form>
    <p><a href="/forgot">Forgot password?</a> · <a href="/register">Create an account</a></p>${oauthButtons()}`, status);

  app.get('/register', (req, res) => registerPage(req, res));
  app.post('/register', async (req, res) => {
    const name = V.str(req.body.name, 100), email = V.str(req.body.email, 254).toLowerCase();
    if (!limit('register:' + req.clientIp, 10, 3600e3)) return registerPage(req, res, { error: 'Too many attempts. Try later.', name, email }, 429);
    try {
      if (name.length < 2) throw new V.HttpError(400, 'Enter your name.');
      V.email(email); V.password(req.body.password);
    } catch (e) { return registerPage(req, res, { error: e.message, name, email }, 400); }
    const hash = await sec.hashPassword(req.body.password); // same work whether or not the address exists
    const r = await db.run('INSERT INTO customers (id, email, name, password_hash, created_at) VALUES (?,?,?,?,?) ON CONFLICT (email) DO NOTHING', sec.id(), email, name, hash, now());
    if (r.changes) await audit(db, req, 'customer.registered', { details: email });
    loginPage(req, res, { ok: 'Registration received. If this email was new, you can sign in now.', email });
  });

  app.get('/login', (req, res) => (req.customer ? res.redirect('/account') : loginPage(req, res)));
  app.post('/login', async (req, res) => {
    const email = V.str(req.body.email, 254).toLowerCase();
    if (!limit('login-ip:' + req.clientIp, 20, 900e3) || !limit('login:' + email, 8, 900e3)) return loginPage(req, res, { error: 'Too many attempts. Wait 15 minutes and try again.', email }, 429);
    const user = await db.get('SELECT * FROM customers WHERE email = ?', email);
    if (!(await sec.verifyPassword(req.body.password || '', user?.password_hash))) return loginPage(req, res, { error: 'Email or password is incorrect.', email }, 401);
    if (user.status !== 'active') return loginPage(req, res, { error: 'This account is not active. Please contact support.', email }, 403);
    await ctx.endSession(req, res, 'customer');
    await ctx.startSession(res, 'customer', user.id, req);
    await db.run('UPDATE customers SET last_login_at = ? WHERE id = ?', now(), user.id);
    await audit(db, req, 'customer.login', { actor: { type: 'customer', id: user.id, name: user.name } });
    res.redirect(303, '/account');
  });
  app.post('/logout', async (req, res) => { await ctx.endSession(req, res, 'customer'); res.redirect(303, '/login'); });

  async function dashboard(req, res, o = {}, status) {
    if (!req.customer) return res.redirect('/login');
    const u = req.customer;
    const logs = await db.all("SELECT ts, action FROM activity_logs WHERE actor_type = 'customer' AND actor_id = ? ORDER BY ts DESC LIMIT 10", u.id);
    const linked = await db.all('SELECT provider FROM oauth_identities WHERE customer_id = ?', u.id);
    const active = (await db.get("SELECT COUNT(*) AS n FROM sessions WHERE kind = 'customer' AND user_id = ? AND impersonator_id IS NULL AND expires_at > ?", u.id, now())).n;
    await view(req, res, 'My account', html`<h1>Hello, ${u.name}</h1>${notes(o)}
      <h2>Profile</h2><p>${u.email}<br><span class="muted">Member since ${u.created_at.slice(0, 10)} · Last sign-in ${(u.last_login_at || '').slice(0, 16).replace('T', ' ') || 'never'} UTC</span></p>
      <h2>Account settings</h2><form method="post" action="/account" class="stack">${hidden(req)}${input('Name', 'name', 'text', u.name)}${input('Phone', 'phone', 'tel', u.phone, '')}<button class="btn">Save</button></form>
      <h2>Security</h2><p>Signed-in sessions: ${active}. Linked sign-in providers: ${linked.map((l) => l.provider).join(', ') || 'none'}.</p>
      ${req.impersonator ? html`<p class="muted">Password changes are blocked during impersonation.</p>` : u.hasPassword ? html`<form method="post" action="/account/password" class="stack">${hidden(req)}${input('Current password', 'current', 'password')}${input('New password', 'password', 'password')}<button class="btn">Change password</button></form>` : html`<p>You sign in with a provider. Use "Forgot password" to add a password.</p>`}
      <h2>Recent activity</h2><ul class="list">${logs.map((l) => html`<li><span>${l.action}</span><span class="muted">${l.ts.slice(0, 16).replace('T', ' ')}</span></li>`)}</ul>
      ${req.impersonator ? '' : html`<form method="post" action="/logout">${hidden(req)}<button class="btn ghost">Sign out</button></form>`}`, status);
  }
  app.get('/account', (req, res) => dashboard(req, res));
  app.post('/account', async (req, res) => {
    if (!req.customer) return res.redirect(303, '/login');
    const name = V.str(req.body.name, 100), phone = V.str(req.body.phone, 30);
    if (name.length < 2 || V.phone(phone) === null) return dashboard(req, res, { error: 'Enter a valid name and phone number.' }, 400);
    await db.run('UPDATE customers SET name = ?, phone = ? WHERE id = ?', name, phone, req.customer.id);
    await audit(db, req, req.impersonator ? 'impersonation.profile_updated' : 'customer.profile_updated', { entity: 'customer', entityId: req.customer.id });
    Object.assign(req.customer, { name, phone });
    dashboard(req, res, { ok: 'Saved.' });
  });
  app.post('/account/password', async (req, res) => {
    if (!req.customer) return res.redirect(303, '/login');
    if (req.impersonator) throw new V.HttpError(403, 'Passwords cannot be changed during impersonation.');
    if (!limit('pw:' + req.customer.id, 10, 900e3)) return dashboard(req, res, { error: 'Too many attempts.' }, 429);
    const user = await db.get('SELECT password_hash FROM customers WHERE id = ?', req.customer.id);
    if (!(await sec.verifyPassword(req.body.current || '', user.password_hash))) return dashboard(req, res, { error: 'Current password is incorrect.' }, 400);
    try { V.password(req.body.password); } catch (e) { return dashboard(req, res, { error: e.message }, 400); }
    await db.run('UPDATE customers SET password_hash = ? WHERE id = ?', await sec.hashPassword(req.body.password), req.customer.id);
    await accounts.revokeAccess(db, 'customer', req.customer.id);
    await ctx.startSession(res, 'customer', req.customer.id, req);
    await audit(db, req, 'password.changed');
    dashboard(req, res, { ok: 'Password changed. Other sessions were signed out.' });
  });

  app.post('/impersonation/exit', async (req, res) => {
    if (req.impersonator) await audit(db, req, 'impersonation.ended', { entity: 'customer', entityId: req.customer.id });
    await ctx.endSession(req, res, 'customer');
    res.redirect(303, '/admin#/customers');
  });

  /* ---------- password recovery (customers and admins) ---------- */
  for (const kind of ['customer', 'admin']) {
    const base = kind === 'admin' ? '/admin' : '';
    const table = kind === 'admin' ? 'admins' : 'customers';
    const show = (req, res, title, content, status = 200) => (kind === 'customer' ? view(req, res, title, content, status)
      : res.status(status).send(page({ title: `${title} · ZYNKRO Admin`, css: ['site'], body: html`<main class="notice">${logoMark}${content}</main>`.s })));
    const forgot = (req, res, o = {}, status) => show(req, res, 'Forgot password', html`<h1>Forgot password</h1>${notes(o)}
      ${config.smtp ? '' : html`<p class="err">Email delivery is not configured on this server, so no reset email can be sent. ${kind === 'admin' ? 'Set SMTP_HOST in .env, or run "npm run reset-admin" on the server.' : 'Please contact ZYNKRO DIGITAL support for a reset link.'}</p>`}
      <form method="post" action="${base}/forgot" class="stack">${hidden(req)}${input('Email', 'email', 'email')}<button class="btn" ${config.smtp ? '' : raw('disabled')}>Send reset link</button></form>`, status);
    app.get(`${base}/forgot`, (req, res) => forgot(req, res));
    app.post(`${base}/forgot`, async (req, res) => {
      if (!limit('forgot:' + req.clientIp, 5, 3600e3)) return forgot(req, res, { error: 'Too many requests. Try later.' }, 429);
      if (!config.smtp) return forgot(req, res, { error: 'No email was sent: SMTP is not configured.' }, 503);
      const user = await db.get(`SELECT id, email, name, status FROM ${table} WHERE email = ?`, V.str(req.body.email, 254).toLowerCase());
      // Sent in the background so response timing does not reveal whether the account exists.
      if (user && user.status === 'active') {
        await audit(db, req, 'password.reset_requested', { entity: kind, entityId: user.id });
        accounts.emailReset(db, config, kind, user).catch((e) => console.error('reset email:', e.message));
      }
      forgot(req, res, { ok: 'If an active account exists for that address, a reset email is being sent. It expires in 1 hour.' });
    });
    const reset = (req, res, o = {}, status) => show(req, res, 'Reset password', html`<h1>Set a new password</h1>${notes(o)}
      ${o.ok ? html`<p><a class="btn" href="${base}/login">Sign in</a></p>` : html`<form method="post" action="${base}/reset" class="stack">${hidden(req)}<input type="hidden" name="token" value="${o.token || ''}">
      ${input('New password', 'password', 'password', '', 'required minlength="10"')}<button class="btn">Change password</button></form>`}`, status);
    app.get(`${base}/reset`, (req, res) => reset(req, res, { token: V.str(req.query.token, 100) }));
    app.post(`${base}/reset`, async (req, res) => {
      const token = V.str(req.body.token, 100);
      if (!limit('reset:' + req.clientIp, 10, 3600e3)) return reset(req, res, { error: 'Too many attempts.', token }, 429);
      try { V.password(req.body.password); } catch (e) { return reset(req, res, { error: e.message, token }, 400); }
      const userId = await accounts.consumeReset(db, kind, token, req.body.password);
      if (!userId) return reset(req, res, { error: 'This link is invalid, expired or already used.', token: '' }, 400);
      await audit(db, req, 'password.reset_completed', { entity: kind, entityId: userId });
      reset(req, res, { ok: 'Password changed.' });
    });
  }

  /* ---------- admin sign-in ---------- */
  const adminLogin = (req, res, o = {}, status = 200) => res.status(status).send(page({ title: 'Admin sign in · ZYNKRO', css: ['site'], head: '<meta name="robots" content="noindex">',
    body: html`<main class="notice">${logoMark}<h1>Admin sign in</h1>${notes(o)}<form method="post" action="/admin/login" class="stack">${hidden(req)}
      ${input('Email', 'email', 'email', o.email)}${input('Password', 'password', 'password')}<button class="btn">Sign in</button></form><p><a href="/admin/forgot">Forgot password?</a></p></main>`.s }));
  app.get('/admin/login', (req, res) => (req.admin ? res.redirect('/admin') : adminLogin(req, res)));
  app.post('/admin/login', async (req, res) => {
    const email = V.str(req.body.email, 254).toLowerCase();
    if (!limit('alogin-ip:' + req.clientIp, 20, 900e3) || !limit('alogin:' + email, 8, 900e3)) return adminLogin(req, res, { error: 'Too many attempts. Wait 15 minutes and try again.', email }, 429);
    const a = await db.get('SELECT * FROM admins WHERE email = ?', email);
    if (!(await sec.verifyPassword(req.body.password || '', a?.password_hash)) || a.status !== 'active') {
      await audit(db, req, 'auth.admin_login_failed', { details: email });
      return adminLogin(req, res, { error: 'Email or password is incorrect, or the account is not active.', email }, 401);
    }
    await ctx.endSession(req, res, 'admin');
    await ctx.startSession(res, 'admin', a.id, req);
    await db.run('UPDATE admins SET last_login_at = ? WHERE id = ?', now(), a.id);
    await audit(db, req, 'admin.login', { actor: { type: 'admin', id: a.id, name: a.name } });
    res.redirect(303, '/admin');
  });

  /* ---------- OAuth / OIDC ---------- */
  app.get('/auth/oauth/:provider', (req, res, next) => {
    const p = oauth.providers(config)[req.params.provider];
    if (!p) return next();
    if (!p.enabled) return loginPage(req, res, { error: `${p.label} sign-in is not configured on this server.` }, 503);
    const flow = { provider: p.name, state: sec.token(16), nonce: sec.token(16), verifier: sec.token(32), exp: Date.now() + 600e3 };
    const body = Buffer.from(JSON.stringify(flow)).toString('base64url');
    ctx.cookie(res, 'zk_oauth', `${body}.${sec.hmac(config.secret, 'oauth' + body)}`, { maxAge: 600, sameSite: p.formPost ? 'None' : 'Lax' });
    res.redirect(oauth.authorizeUrl(p, flow));
  });

  async function callback(req, res, next) {
    const p = oauth.providers(config)[req.params.provider];
    if (!p?.enabled) return next();
    const input = req.method === 'POST' ? req.body : req.query;
    const fail = (msg) => loginPage(req, res, { error: msg }, 400);
    const [body, sig] = String(req.cookies.zk_oauth || '').split('.');
    ctx.cookie(res, 'zk_oauth', '', { maxAge: 0 });
    if (!sig || !sec.safeEqual(sig, sec.hmac(config.secret, 'oauth' + body))) return fail('Sign-in expired. Please try again.');
    const flow = JSON.parse(Buffer.from(body, 'base64url'));
    if (flow.provider !== p.name || flow.exp < Date.now() || input.state !== flow.state || !input.code) return fail('Sign-in was cancelled or expired.');
    let claims;
    try { claims = await oauth.exchange(p, { code: String(input.code), verifier: flow.verifier, nonce: flow.nonce }); }
    catch (e) { console.error(`[oauth ${p.name}] ${e.message}`); return fail(`${p.label} sign-in failed.`); }
    const email = String(claims.email || '').toLowerCase();
    const verified = p.trustsEmail && (claims.email_verified === true || claims.email_verified === 'true');
    let user = await db.get('SELECT c.* FROM oauth_identities o JOIN customers c ON c.id = o.customer_id WHERE o.provider = ? AND o.subject = ?', p.name, claims.sub);
    if (!user) {
      if (!V.isEmail(email)) return fail(`${p.label} did not share an email address.`);
      user = await db.get('SELECT * FROM customers WHERE email = ?', email);
      if (user && !verified) return fail('An account with this email already exists. Sign in with your password.');
      if (user && !user.email_verified) {
        // Whoever registered this address never proved ownership: remove their password and sessions.
        await db.run('UPDATE customers SET password_hash = NULL, email_verified = 1 WHERE id = ?', user.id);
        await accounts.revokeAccess(db, 'customer', user.id);
      }
      if (!user) {
        user = { id: sec.id(), status: 'active', name: V.str(claims.name, 100) || email.split('@')[0] };
        await db.run('INSERT INTO customers (id, email, name, email_verified, created_at) VALUES (?,?,?,?,?)', user.id, email, user.name, verified, now());
      }
      await db.run('INSERT INTO oauth_identities (provider, subject, customer_id, created_at) VALUES (?,?,?,?)', p.name, claims.sub, user.id, now());
    }
    if (user.status !== 'active') return fail('This account is not active.');
    await ctx.startSession(res, 'customer', user.id, req);
    await db.run('UPDATE customers SET last_login_at = ? WHERE id = ?', now(), user.id);
    await audit(db, req, 'customer.login', { actor: { type: 'customer', id: user.id, name: user.name }, details: p.name });
    res.redirect(303, '/account');
  }
  app.get('/auth/oauth/:provider/callback', callback);
  app.post('/auth/oauth/:provider/callback', callback);
};
