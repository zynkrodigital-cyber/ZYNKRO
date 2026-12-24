'use strict';
/* Small DOM helpers. All dynamic text goes through textContent, never innerHTML. */
const UI = (() => {
  function el(tag, props, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v === undefined || v === null) continue;
      if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (k === 'class') e.className = v;
      else if (k in e && k !== 'list') e[k] = v;
      else e.setAttribute(k, v);
    }
    e.append(...kids.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
    return e;
  }
  let csrf = '';
  async function api(path, { method = 'GET', body, raw } = {}) {
    const headers = { 'x-csrf-token': csrf };
    if (body && !raw) headers['Content-Type'] = 'application/json';
    if (raw) headers['Content-Type'] = 'application/octet-stream';
    const res = await fetch('/api/admin' + path, { method, headers, body: raw ? body : body && JSON.stringify(body) });
    if (res.status === 401) { location.href = '/admin/login'; throw new Error('Signed out'); }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    return data;
  }
  function toast(message, bad) {
    const t = el('div', { class: 'toast' + (bad ? ' bad' : ''), role: 'status' }, message);
    (document.querySelector('dialog[open]:last-of-type') || document.body).append(t);
    setTimeout(() => t.remove(), 4000);
  }
  /* Runs an action and reports its real outcome. */
  const act = async (fn, ok) => { try { const r = await fn(); if (ok) toast(ok); return r; } catch (e) { toast(e.message, true); return undefined; } };

  function modal(title, content, { drawer } = {}) {
    const d = el('dialog', { class: drawer ? 'drawer' : '' });
    const close = () => d.close();
    d.append(el('div', { class: 'head' }, el('h1', {}, title), el('button', { type: 'button', onclick: close, 'aria-label': 'Close' }, '✕')), content);
    d.addEventListener('close', () => d.remove());
    document.body.append(d); d.showModal();
    return { el: d, close };
  }
  /* fields: {key,label,type,options,value} */
  function fieldInput(f) {
    const value = f.value ?? '';
    let input;
    if (f.type === 'select') {
      input = el('select', { name: f.key }, f.options.map((o) => { const [v, t] = Array.isArray(o) ? o : [o, o]; return el('option', { value: v }, t); }));
      input.value = value;
    } else if (f.type === 'textarea' || f.type === 'list') input = el('textarea', { name: f.key, rows: f.rows || 4, value });
    else if (f.type === 'checkbox') input = el('input', { name: f.key, type: 'checkbox', checked: !!f.value });
    else input = el('input', { name: f.key, type: ['password', 'email', 'number', 'date', 'color'].includes(f.type) ? f.type : 'text', value, autocomplete: f.type === 'password' ? 'new-password' : 'off' });
    return input;
  }
  function form(fields, submitLabel, onSubmit, extra = []) {
    const inputs = {}, error = el('p', { class: 'error', role: 'alert' });
    const rows = fields.map((f) => {
      const i = (inputs[f.key] = fieldInput(f));
      return el('label', {}, f.type === 'checkbox' ? [i, f.label] : [f.label, i]);
    });
    const submit = el('button', { class: 'primary', type: 'submit' }, submitLabel);
    const values = () => Object.fromEntries(fields.map((f) => [f.key, f.type === 'checkbox' ? inputs[f.key].checked : inputs[f.key].value]));
    return el('form', { onsubmit: async (e) => {
      e.preventDefault(); error.textContent = ''; submit.disabled = true;
      try { await onSubmit(values()); } catch (err) { error.textContent = err.message; } // entered values stay in place
      submit.disabled = false;
    } }, rows, error, el('div', { class: 'row' }, submit, extra));
  }
  function ask(title, fields, label = 'Confirm') {
    return new Promise((resolve) => {
      let done = false;
      const m = modal(title, form(fields, label, async (v) => { done = true; resolve(v); m.close(); }));
      m.el.addEventListener('close', () => { if (!done) resolve(null); });
    });
  }
  const confirmAction = async (message) => !!(await ask(message, [], 'Yes, continue'));
  function table(columns, rows, empty = 'Nothing here yet.') {
    if (!rows.length) return el('div', { class: 'table' }, el('div', { class: 'empty' }, empty));
    return el('div', { class: 'table' }, el('table', {},
      el('thead', {}, el('tr', {}, columns.map((c) => el('th', { class: c.sort ? 'sort' : '', onclick: c.sort }, c.label)))),
      el('tbody', {}, rows.map((r) => el('tr', {}, columns.map((c) => el('td', {}, c.render ? c.render(r) : String(r[c.key] ?? ''))))))));
  }
  const pager = (d, go) => el('div', { class: 'pager' }, `${d.total} records`,
    el('button', { disabled: d.page <= 1, onclick: () => go(d.page - 1) }, '←'), `${d.page} / ${Math.max(1, Math.ceil(d.total / d.per))}`,
    el('button', { disabled: d.page * d.per >= d.total, onclick: () => go(d.page + 1) }, '→'));
  const tag = (t) => el('span', { class: `tag ${t}` }, t);
  const money = (paise) => '₹' + (paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 });
  const when = (iso) => (iso ? new Date(iso).toLocaleString() : '—');

  function chart(series) {
    const NS = 'http://www.w3.org/2000/svg', W = 600, H = 200;
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${W} ${H + 20}`); svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'Visits chart');
    const add = (tagName, attrs, text) => { const n = document.createElementNS(NS, tagName); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); if (text !== undefined) n.textContent = text; svg.append(n); return n; };
    const max = Math.max(1, ...series.map((s) => s.nfc + s.qr + s.profile)), step = W / Math.max(1, series.length);
    add('text', { x: 2, y: 12, fill: '#8d99bd', 'font-size': 11 }, `max ${max}`);
    series.forEach((s, i) => {
      let y = H;
      for (const [k, color] of [['nfc', '#2f7bff'], ['qr', '#8b5cf6'], ['profile', '#22d3ee']]) {
        const h = (s[k] / max) * (H - 20);
        y -= h;
        const r = add('rect', { x: i * step + step * 0.15, y, width: step * 0.7, height: h, fill: color });
        const title = document.createElementNS(NS, 'title'); title.textContent = `${s.label} ${k}: ${s[k]}`; r.append(title);
      }
    });
    add('line', { x1: 0, x2: W, y1: H, y2: H, stroke: '#1d2850' });
    if (series.length) { add('text', { x: 0, y: H + 15, fill: '#8d99bd', 'font-size': 11 }, series[0].label); add('text', { x: W, y: H + 15, fill: '#8d99bd', 'font-size': 11, 'text-anchor': 'end' }, series.at(-1).label); }
    return el('div', { class: 'panel chart' }, svg, el('div', { class: 'legend' }, [['NFC', '#2f7bff'], ['QR', '#8b5cf6'], ['Direct', '#22d3ee']].map(([n, c]) => el('span', {}, el('i', { style: `background:${c}` }), n))));
  }
  function pickFile(accept) {
    return new Promise((resolve) => {
      const i = el('input', { type: 'file', accept, onchange: () => resolve(i.files[0]) });
      i.click();
    });
  }
  async function upload(scope, { businessId = '', video = false } = {}) {
    const file = await pickFile(video ? 'image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm' : 'image/png,image/jpeg,image/webp,image/gif');
    if (!file) return null;
    toast('Uploading…');
    return api(`/uploads?${new URLSearchParams({ scope, businessId, name: file.name, video: video ? '1' : '' })}`, { method: 'POST', body: file, raw: true });
  }
  return { el, api, act, toast, modal, form, ask, confirmAction, table, pager, tag, money, when, chart, upload, setCsrf: (t) => { csrf = t; } };
})();
