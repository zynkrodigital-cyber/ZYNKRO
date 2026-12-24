'use strict';
const Views = (() => {
  const { el, api, act, toast, modal, form, ask, confirmAction, table, pager, tag, money, when, chart, upload } = UI;
  let me, reload;
  const can = (module, level = 2) => me.permissions[module] >= level;
  const btn = (text, onclick, cls = '') => el('button', { type: 'button', class: cls, onclick }, text);
  const head = (title, ...actions) => el('div', { class: 'head' }, el('h1', {}, title), el('div', { class: 'row' }, actions));
  const qs = (o) => '?' + new URLSearchParams(Object.fromEntries(Object.entries(o).filter(([, v]) => v !== '' && v !== undefined)));
  const mutate = async (path, method, body, message) => { const r = await act(() => api(path, { method, body }), message); if (r !== undefined) reload(); return r; };

  /* Generic searchable, paginated list. */
  async function listView(root, { title, actions = [], filters = [], load, columns, state = {} }) {
    const body = el('div');
    const controls = filters.map((f) => {
      const input = f.options ? el('select', {}, f.options.map(([v, t]) => el('option', { value: v }, t)))
        : el('input', { type: f.type || 'search', placeholder: f.label });
      input.value = state[f.key] || ''; input.setAttribute('aria-label', f.label);
      input.addEventListener(f.options || f.type === 'date' ? 'change' : 'input', () => { state[f.key] = input.value; state.page = 1; clearTimeout(state.timer); state.timer = setTimeout(draw, 250); });
      return input;
    });
    async function draw() {
      const { timer, ...query } = state;
      const data = await act(() => load(query));
      if (!data) return;
      body.replaceChildren(data.summary || '', table(columns(state, draw), data.rows, 'No records match.'), data.per ? pager(data, (p) => { state.page = p; draw(); }) : '');
    }
    root.append(head(title, actions, btn('Refresh', draw)), filters.length ? el('div', { class: 'row', style: 'margin-bottom:12px' }, controls) : '', body);
    await draw();
  }
  const statusOptions = [['', 'All statuses'], ['active', 'Active'], ['inactive', 'Inactive'], ['suspended', 'Suspended']];

  /* ---------- overview ---------- */
  async function overview(root) {
    const d = await api('/overview'), m = d.metrics;
    const items = [['Businesses', m.businesses], ['Active', m.activeBusinesses], ['Inactive / suspended', m.inactiveBusinesses], ['NFC cards', m.cards], ['Assigned', m.assignedCards],
      ['Unassigned', m.unassignedCards], ['Sold cards', m.soldCards], ['QR scans', m.qrScans], ['NFC visits', m.nfcVisits], ['Profile views', m.profileViews], ['Revenue', money(m.revenuePaise)]];
    root.append(head('Overview'), el('div', { class: 'metrics' }, items.map(([l, v]) => el('div', { class: 'metric' }, el('b', {}, String(v)), el('span', {}, l)))),
      el('h2', {}, 'Visits, last 14 days'), chart(d.series), el('h2', {}, 'Recent activity'),
      table([{ label: 'When', render: (r) => when(r.ts) }, { label: 'Who', key: 'actor_name' }, { label: 'Action', key: 'action' }, { label: 'Details', key: 'details' }], d.activity, 'No activity to show.'));
  }

  /* ---------- businesses ---------- */
  const BIZ_FIELDS = (b = {}) => [['name', 'Business name'], ['slug', 'Profile address (optional)'], ['category', 'Category'], ['location', 'Location (city/area)'], ['description', 'Short description', 'textarea'], ['badge', 'Badge text, e.g. Verified (optional)']]
    .map(([key, label, type]) => ({ key, label, type, value: b[key] }));
  async function businesses(root, id, query) {
    if (id) return business(root, id);
    await listView(root, {
      title: 'Businesses', state: { q: query || '' },
      actions: can('businesses') ? [btn('New business', () => {
        const m = modal('New business', form(BIZ_FIELDS(), 'Create', async (v) => { const r = await api('/businesses', { method: 'POST', body: v }); m.close(); location.hash = `#/businesses/${r.id}`; }));
      }, 'primary')] : [],
      filters: [{ key: 'q', label: 'Search name, address or category' }, { key: 'status', label: 'Status', options: statusOptions }],
      load: (s) => api('/businesses' + qs(s)),
      columns: () => [{ label: 'Name', render: (r) => el('a', { href: `#/businesses/${r.id}` }, r.name) }, { label: 'Category', key: 'category' }, { label: 'Location', key: 'location' },
        { label: 'Status', render: (r) => tag(r.status) }, { label: 'Published', render: (r) => (r.published ? 'Yes' : 'No') }, { label: 'Cards', key: 'cards' }],
    });
  }
  async function business(root, id) {
    const [d, cat] = await Promise.all([api(`/businesses/${id}`), api('/catalog')]);
    const b = d.business, editable = can('businesses');
    const state = (body, msg) => mutate(`/businesses/${id}/state`, 'POST', body, msg);
    const save = (patch, msg = 'Saved') => mutate(`/businesses/${id}`, 'PUT', patch, msg);
    const image = (key, label, scopeNote) => el('div', { class: 'panel' }, el('h3', {}, label), b[key] ? el('img', { class: 'thumb', src: `/media/${b[key]}`, alt: label }) : el('p', { class: 'muted' }, scopeNote),
      editable ? el('div', { class: 'row' }, btn(b[key] ? 'Replace' : 'Upload', async () => { const u = await act(() => upload('business', { businessId: id })); if (u) save({ [key]: u.id }, 'Image saved'); }), b[key] ? btn('Remove', () => save({ [key]: null }, 'Removed'), 'danger') : null) : null);

    const theme = b.theme;
    const themeForm = form([
      { key: 'preset', label: 'Theme', type: 'select', options: [['', 'Default'], ...Object.keys(cat.presets).map((k) => [k, k])], value: theme.preset },
      { key: 'buttonStyle', label: 'Button style', type: 'select', options: [['', 'Default'], 'rounded', 'pill', 'square', 'outline'], value: theme.buttonStyle },
      { key: 'header', label: 'Profile layout', type: 'select', options: [['', 'Default'], 'centered', 'left', 'cover'], value: theme.header },
      { key: 'useAccent', label: 'Use custom accent colours', type: 'checkbox', value: !!theme.accent },
      { key: 'accent', label: 'Accent', type: 'color', value: theme.accent || '#2f7bff' }, { key: 'accent2', label: 'Second accent', type: 'color', value: theme.accent2 || '#8b5cf6' },
    ], 'Save theme', async ({ useAccent, accent, accent2, ...t }) => { await api(`/businesses/${id}`, { method: 'PUT', body: { theme: useAccent ? { ...t, accent, accent2 } : t } }); toast('Theme saved'); });

    const move = (i, delta) => {
      const ids = d.components.map((c) => c.id);
      [ids[i], ids[i + delta]] = [ids[i + delta], ids[i]];
      mutate(`/businesses/${id}/components/order`, 'POST', { ids });
    };
    const list = d.components.map((c, i) => el('div', { class: 'comp' },
      el('div', {}, el('b', {}, c.title || cat.types[c.type].label), ' ', el('span', { class: 'muted' }, `${cat.types[c.type].label} · ${c.layout}`), ' ', c.configured ? '' : tag('incomplete')),
      editable ? el('div', { class: 'row' },
        el('label', { style: 'margin:0' }, el('input', { type: 'checkbox', checked: !!c.enabled, onchange: (e) => mutate(`/components/${c.id}`, 'PUT', { enabled: e.target.checked }, e.target.checked ? 'Shown' : 'Hidden') }), 'On'),
        el('button', { disabled: i === 0, onclick: () => move(i, -1), 'aria-label': 'Move up' }, '↑'), el('button', { disabled: i === d.components.length - 1, onclick: () => move(i, 1), 'aria-label': 'Move down' }, '↓'),
        btn('Edit', () => editComponent(id, cat, c.type, c)),
        can('businesses', 3) ? btn('Delete', async () => { if (await confirmAction('Delete this component?')) mutate(`/components/${c.id}`, 'DELETE', undefined, 'Deleted'); }, 'danger') : null) : null));
    const typeSelect = el('select', { 'aria-label': 'Component type' }, Object.entries(cat.types).map(([k, t]) => el('option', { value: k }, t.label)));

    root.append(
      head(b.name, el('a', { class: 'button', href: '#/businesses' }, '← All'), el('a', { class: 'button', href: d.publicUrl, target: '_blank', rel: 'noopener' }, 'Open profile'),
        editable ? [btn(b.published ? 'Unpublish' : 'Publish', () => state({ published: !b.published }, 'Updated'), 'primary'),
          b.status === 'active' ? [btn('Deactivate', () => state({ status: 'inactive' }, 'Deactivated')), btn('Suspend', () => state({ status: 'suspended' }, 'Suspended'), 'danger')]
            : btn('Reactivate', () => state({ status: 'active' }, 'Reactivated'))] : null),
      el('p', {}, tag(b.status), ' ', b.published ? 'Published' : 'Not published (the public cannot see it)', ' · ', el('span', { class: 'muted' }, d.publicUrl)),
      el('div', { class: 'cols' },
        el('div', { class: 'panel' }, el('h3', {}, 'Details'), editable ? form(BIZ_FIELDS(b), 'Save details', async (v) => { await api(`/businesses/${id}`, { method: 'PUT', body: v }); toast('Saved'); reload(); }) : el('p', {}, b.description)),
        el('div', {}, image('logo_id', 'Logo', 'No logo uploaded'), image('cover_id', 'Cover image', 'Optional'), editable ? el('div', { class: 'panel' }, el('h3', {}, 'Appearance'), themeForm) : null)),
      el('h2', {}, 'Profile components'),
      editable ? el('div', { class: 'row', style: 'margin-bottom:10px' }, typeSelect, btn('Add component', () => editComponent(id, cat, typeSelect.value), 'primary')) : '',
      list.length ? list : el('p', { class: 'muted' }, 'No components yet.'),
      el('h2', {}, 'Cards'), table([{ label: 'Card', key: 'code' }, { label: 'Status', render: (r) => tag(r.status) }, { label: '', render: (r) => (can('cards') ? btn('Unassign', () => mutate(`/cards/${r.id}/unassign`, 'POST', {}, 'Unassigned')) : '') }], d.cards, 'No card assigned. The profile works without one.'),
      can('cards') ? btn('Assign a card', async () => {
        const free = await act(() => api('/cards?filter=unassigned'));
        if (!free) return;
        if (!free.rows.length) return toast('There are no unassigned cards. Create cards first.', true);
        const v = await ask('Assign card', [{ key: 'card', label: 'Unassigned card', type: 'select', options: free.rows.map((c) => [c.id, c.code]), value: free.rows[0].id }], 'Assign');
        if (v) mutate(`/cards/${v.card}/assign`, 'POST', { businessId: id }, 'Assigned');
      }) : '',
      el('h2', {}, 'Assignment history'), table([{ label: 'Card', key: 'code' }, { label: 'From', render: (r) => when(r.assigned_at) }, { label: 'To', render: (r) => (r.unassigned_at ? when(r.unassigned_at) : 'current') }, { label: 'By', key: 'assigned_by' }], d.history));
  }
  function editComponent(businessId, cat, type, existing) {
    const def = cat.types[type], data = existing?.data || {};
    let ids = [...(data.ids || [])];
    const gallery = el('div');
    const drawGallery = () => gallery.replaceChildren(el('div', { class: 'row' }, ids.map((m) => el('div', {}, el('img', { class: 'thumb', src: `/media/${m}`, alt: 'media item (video has no preview)' }), btn('Remove', () => { ids = ids.filter((x) => x !== m); drawGallery(); }, 'danger')))),
      btn('Upload photo or video', async () => { const u = await act(() => upload('business', { businessId, video: true })); if (u) { ids.push(u.id); drawGallery(); } }));
    const fields = [{ key: '_title', label: 'Title (optional)', value: existing?.title }, { key: '_layout', label: 'Layout', type: 'select', options: cat.layouts, value: existing?.layout || 'tile' },
      ...def.fields.filter((f) => f.type !== 'gallery').map((f) => ({ ...f, value: f.type === 'list' ? (data[f.key] || []).map((r) => r.join(' | ')).join('\n') : f.type === 'password' ? '' : data[f.key] }))];
    const f = form(fields, existing ? 'Save' : 'Add', async ({ _title, _layout, ...values }) => {
      if (def.fields.some((x) => x.type === 'gallery')) values.ids = ids;
      const body = { type, title: _title, layout: _layout, data: values };
      await api(existing ? `/components/${existing.id}` : `/businesses/${businessId}/components`, { method: existing ? 'PUT' : 'POST', body });
      m.close(); reload();
    });
    const hasGallery = def.fields.some((x) => x.type === 'gallery');
    if (hasGallery) drawGallery();
    const m = modal(def.label, el('div', {}, hasGallery ? gallery : null, type === 'wifi' && data.hasPassword ? el('p', { class: 'muted' }, 'A password is saved. It is never shown here.') : null, f));
  }

  /* ---------- cards ---------- */
  async function cards(root) {
    let all = [];
    const assign = async (card) => {
      if (!all.length) return toast('Create a business first.', true);
      const v = await ask(`Assign ${card.code}`, [{ key: 'businessId', label: 'Business', type: 'select', options: all.map((b) => [b.id, b.name]), value: card.business_id || all[0].id }], 'Assign');
      if (v) mutate(`/cards/${card.id}/assign`, 'POST', v, 'Card assigned');
    };
    const detail = async (card) => {
      const d = await act(() => api(`/cards/${card.id}`));
      if (!d) return;
      modal(d.card.code, el('div', {}, el('p', {}, tag(d.card.status), ' ', d.business ? d.business.name : 'Unassigned'),
        el('p', {}, 'NFC URL (write this to the tag): ', el('code', {}, d.card.nfcUrl)), el('p', {}, 'QR URL: ', el('code', {}, d.card.qrUrl)),
        el('h2', {}, 'Analytics'), table([{ label: 'Source', key: 'source' }, { label: 'Visits', key: 'n' }, { label: 'Approx. visitors', key: 'visitors' }], d.analytics, 'No visits yet.'),
        el('h2', {}, 'Assignment history'), table([{ label: 'Business', key: 'name' }, { label: 'From', render: (r) => when(r.assigned_at) }, { label: 'To', render: (r) => (r.unassigned_at ? when(r.unassigned_at) : 'current') }, { label: 'By', key: 'assigned_by' }], d.history, 'Never assigned.')), { drawer: true });
    };
    await listView(root, {
      title: 'NFC Cards',
      actions: can('cards') ? [btn('Create cards', async () => { const v = await ask('Create cards', [{ key: 'count', label: 'How many (1–500)', type: 'number', value: 1 }], 'Create'); if (v) mutate('/cards', 'POST', v, 'Cards created'); }, 'primary')] : [],
      filters: [{ key: 'q', label: 'Search card ID or business' }, { key: 'filter', label: 'Filter', options: [['', 'All cards'], ['assigned', 'Assigned'], ['unassigned', 'Unassigned'], ...statusOptions.slice(1)] }],
      load: async (s) => { const d = await api('/cards' + qs(s)); all = d.businesses; return d; },
      columns: () => [{ label: 'Card ID', render: (r) => btn(r.code, () => detail(r)) }, { label: 'Business', render: (r) => r.business_name || '—' }, { label: 'Status', render: (r) => tag(r.status) }, { label: 'Sold', render: (r) => (r.sold ? 'Yes' : 'No') },
        { label: 'Actions', render: (r) => (can('cards') ? el('div', { class: 'row' }, btn(r.business_id ? 'Reassign' : 'Assign', () => assign(r)), r.business_id ? btn('Unassign', () => mutate(`/cards/${r.id}/unassign`, 'POST', {}, 'Unassigned')) : null,
          r.status === 'active' ? [btn('Deactivate', () => mutate(`/cards/${r.id}/status`, 'POST', { status: 'inactive' })), btn('Suspend', () => mutate(`/cards/${r.id}/status`, 'POST', { status: 'suspended' }), 'danger')]
            : btn(r.status === 'suspended' ? 'Reactivate' : 'Activate', () => mutate(`/cards/${r.id}/status`, 'POST', { status: 'active' }))) : '') }],
    });
  }

  /* ---------- QR ---------- */
  async function qr(root) {
    const d = await api('/qr/cards');
    root.append(head('QR codes'), el('p', { class: 'muted' }, `Codes point to ${d.baseUrl}. Set BASE_URL to your live domain before printing.`),
      table([{ label: 'QR', render: (r) => el('img', { class: 'thumb', loading: 'lazy', src: `/api/admin/qr/${r.code}.svg`, alt: `QR for ${r.code}` }) }, { label: 'Card', key: 'code' }, { label: 'Business', render: (r) => r.business_name || '—' },
        { label: 'QR URL', key: 'qrUrl' }, { label: 'Download', render: (r) => el('a', { href: `/api/admin/qr/${r.code}.svg?download=1` }, 'SVG') }], d.rows, 'Create cards first.'));
  }

  /* ---------- sales ---------- */
  async function sales(root) {
    let options = { businesses: [], cards: [] };
    const edit = async (s) => {
      const fields = [{ key: 'buyer', label: 'Buyer name', value: s?.buyer }, { key: 'amount', label: 'Amount (₹)', value: s ? s.amount_paise / 100 : '' },
        { key: 'soldOn', label: 'Date', type: 'date', value: s?.sold_on || new Date().toISOString().slice(0, 10) },
        { key: 'cardId', label: 'Card', type: 'select', options: [['', 'No card'], ...options.cards.map((c) => [c.id, c.code])], value: s?.card_id },
        { key: 'businessId', label: 'Business', type: 'select', options: [['', "Use the card's business / none"], ...options.businesses.map((b) => [b.id, b.name])], value: s?.business_id },
        { key: 'notes', label: 'Notes', type: 'textarea', value: s?.notes }];
      const m = modal(s ? 'Edit sale' : 'Record sale', form(fields, 'Save', async (v) => { await api(s ? `/sales/${s.id}` : '/sales', { method: s ? 'PUT' : 'POST', body: v }); m.close(); reload(); }));
    };
    await listView(root, {
      title: 'Sales', actions: can('sales') ? [btn('Record sale', () => edit(), 'primary')] : [],
      filters: [{ key: 'q', label: 'Search buyer, business or card' }, { key: 'status', label: 'Status', options: [['', 'All'], ['completed', 'Completed'], ['reversed', 'Reversed']] }, { key: 'from', label: 'From', type: 'date' }, { key: 'to', label: 'To', type: 'date' }],
      load: async (s) => {
        const d = await api('/sales' + qs(s));
        options = d.options;
        d.summary = el('p', {}, `Revenue: ${money(d.revenuePaise)} · Sold cards: ${d.soldCards}`);
        return d;
      },
      columns: () => [{ label: 'Date', key: 'sold_on' }, { label: 'Buyer', key: 'buyer' }, { label: 'Business', render: (r) => r.business_name || '—' }, { label: 'Card', render: (r) => r.card_code || '—' },
        { label: 'Amount', render: (r) => money(r.amount_paise) }, { label: 'Status', render: (r) => tag(r.status) },
        { label: 'Actions', render: (r) => el('div', { class: 'row' }, can('sales') ? btn('Edit', () => edit(r)) : null,
          can('sales') && r.status === 'completed' ? btn('Reverse', async () => { const v = await ask('Reverse this sale?', [{ key: 'reason', label: 'Reason' }], 'Reverse'); if (v) mutate(`/sales/${r.id}/reverse`, 'POST', v, 'Sale reversed'); }) : null,
          can('sales', 3) ? btn('Delete', async () => { if (await confirmAction('Permanently delete this sale?')) mutate(`/sales/${r.id}?confirm=yes`, 'DELETE', undefined, 'Deleted'); }, 'danger') : null) }],
    });
  }

  /* ---------- analytics ---------- */
  async function analytics(root) {
    const state = {}, body = el('div');
    async function draw() {
      const d = await act(() => api('/analytics' + qs(state)));
      if (!d) return;
      const select = (key, label, opts) => { const s = el('select', { 'aria-label': label, onchange: () => { state[key] = s.value; draw(); } }, [['', label], ...opts].map(([v, t]) => el('option', { value: v }, t))); s.value = state[key] || ''; return s; };
      const date = (key, value) => el('input', { type: 'date', value, 'aria-label': key, onchange: (e) => { state[key] = e.target.value; draw(); } });
      const t = d.totals;
      body.replaceChildren(
        el('div', { class: 'row', style: 'margin-bottom:12px' }, date('from', d.from), date('to', d.to),
          select('businessId', 'All businesses', d.options.businesses.map((b) => [b.id, b.name])), select('cardId', 'All cards', d.options.cards.map((c) => [c.id, c.code])),
          select('source', 'All sources', [['nfc', 'NFC'], ['qr', 'QR'], ['profile', 'Direct link']]), select('group', 'Daily', [['week', 'Weekly'], ['month', 'Monthly']])),
        el('div', { class: 'metrics' }, [['Profile views', t.views], ['NFC visits', t.nfc], ['QR visits', t.qr], ['Approx. unique visitors', t.unique_visitors], ['Repeat visits', t.repeat_visits], ['Sales', d.sales.count], ['Revenue', money(d.sales.revenue_paise)]]
          .map(([l, v]) => el('div', { class: 'metric' }, el('b', {}, String(v)), el('span', {}, l)))),
        el('h2', {}, 'Visits over time'), chart(d.series),
        el('div', { class: 'cols' }, el('div', {}, el('h2', {}, 'By business'), table([{ label: 'Business', key: 'name' }, { label: 'Views', key: 'n' }], d.byBusiness, 'No visits in this period.')),
          el('div', {}, el('h2', {}, 'By card'), table([{ label: 'Card', key: 'name' }, { label: 'Visits', key: 'n' }], d.byCard, 'No card visits in this period.'))),
        el('p', { class: 'muted' }, 'Visits are successful page requests after bot and duplicate filtering; they do not prove a physical tap. Unique visitors are estimated per month without storing IP addresses.'));
    }
    root.append(head('Analytics', btn('Refresh', draw)), body);
    await draw();
  }

  /* ---------- customers ---------- */
  const showDelivery = (r) => {
    if (r?.link) modal('One-time reset link', el('div', {}, el('p', {}, `Give this to the account owner only. It expires in ${r.expiresInMinutes} minutes.`), el('textarea', { readOnly: true, rows: 3, value: r.link })));
    else if (r) toast(r.delivery.status === 'sent' ? 'Email accepted by the mail server.' : `Email ${r.delivery.status}: ${r.delivery.error}`, r.delivery.status !== 'sent');
  };
  const resetChooser = async (path) => {
    const v = await ask('Password reset', [{ key: 'mode', label: 'Method', type: 'select', options: [['email', 'Send reset email'], ['link', 'Generate a one-time link']], value: 'email' }], 'Continue');
    if (v) showDelivery(await act(() => api(path, { method: 'POST', body: v })));
  };
  async function customers(root) {
    await listView(root, {
      title: 'Customers',
      actions: can('customers') ? [btn('New customer', () => {
        const m = modal('New customer', form([{ key: 'name', label: 'Name' }, { key: 'email', label: 'Email', type: 'email' }, { key: 'phone', label: 'Phone' }, { key: 'password', label: 'Temporary password', type: 'password' }], 'Create',
          async (v) => { await api('/customers', { method: 'POST', body: v }); m.close(); reload(); }));
      }, 'primary')] : [],
      filters: [{ key: 'q', label: 'Search name or email' }, { key: 'status', label: 'Status', options: statusOptions }],
      load: (s) => api('/customers' + qs(s)),
      columns: () => [{ label: 'Name', key: 'name' }, { label: 'Email', key: 'email' }, { label: 'Registered', render: (r) => when(r.created_at) }, { label: 'Last login', render: (r) => when(r.last_login_at) }, { label: 'Status', render: (r) => tag(r.status) },
        { label: 'Actions', render: (r) => el('div', { class: 'row' }, can('customers') ? [
          r.status === 'active' ? [btn('View as', async () => { const v = await ask(`View ${r.name}'s account`, [{ key: 'reason', label: 'Reason (recorded)' }], 'Start'); if (!v) return; const out = await act(() => api(`/customers/${r.id}/impersonate`, { method: 'POST', body: v })); if (out) location.href = out.url; }),
            btn('Reset password', () => resetChooser(`/customers/${r.id}/reset`)), btn('Deactivate', () => mutate(`/customers/${r.id}/status`, 'POST', { status: 'inactive' }, 'Deactivated')), btn('Suspend', () => mutate(`/customers/${r.id}/status`, 'POST', { status: 'suspended' }, 'Suspended'), 'danger')]
            : btn('Reactivate', () => mutate(`/customers/${r.id}/status`, 'POST', { status: 'active' }, 'Reactivated'))] : null,
          can('customers', 3) ? btn('Delete', async () => { if (await confirmAction(`Delete ${r.email}?`)) mutate(`/customers/${r.id}`, 'DELETE', undefined, 'Deleted'); }, 'danger') : null) }],
    });
  }

  /* ---------- administrators ---------- */
  async function admins(root) {
    const d = await api('/admins'), chief = me.admin.chief;
    const levels = [['0', 'Restricted'], ['1', 'View only'], ['2', 'View + edit'], ['3', 'View + edit + delete']];
    const editor = (a) => {
      const fields = [{ key: 'name', label: 'Display name', value: a?.name }];
      if (!a?.is_chief) fields.push({ key: 'email', label: 'Email', type: 'email', value: a?.email });
      if (!a) fields.push({ key: 'password', label: 'Initial password', type: 'password' });
      if (!a?.is_chief) for (const [k, label] of Object.entries(me.modules)) fields.push({ key: `p_${k}`, label, type: 'select', options: levels, value: String(a?.permissions[k] || 0) });
      const m = modal(a ? 'Edit administrator' : 'New administrator', form(fields, 'Save', async (v) => {
        const body = { name: v.name, email: v.email, password: v.password };
        if (!a?.is_chief) body.permissions = Object.fromEntries(Object.keys(me.modules).map((k) => [k, Number(v[`p_${k}`])]));
        await api(a ? `/admins/${a.id}` : '/admins', { method: a ? 'PUT' : 'POST', body });
        m.close(); reload();
      }), { drawer: true });
    };
    root.append(head('Admin management', chief ? btn('New admin', () => editor(), 'primary') : null), chief ? '' : el('p', { class: 'muted' }, 'Only the Chief Admin can change administrator accounts.'),
      table([{ label: 'Name', key: 'name' }, { label: 'Email', key: 'email' }, { label: 'Role', render: (r) => (r.is_chief ? 'Chief Admin' : 'Admin') }, { label: 'Status', render: (r) => tag(r.status) }, { label: 'Last login', render: (r) => when(r.last_login_at) },
        { label: 'Actions', render: (r) => (!chief ? '' : el('div', { class: 'row' }, btn('Edit', () => editor(r)), btn('Reset password', () => resetChooser(`/admins/${r.id}/reset`)), btn('Revoke links', () => mutate(`/admins/${r.id}/reset`, 'POST', { revoke: true }, 'Reset links revoked')),
          r.is_chief ? null : [r.status === 'active' ? [btn('Deactivate', () => mutate(`/admins/${r.id}/status`, 'POST', { status: 'inactive' })), btn('Suspend', () => mutate(`/admins/${r.id}/status`, 'POST', { status: 'suspended' }))] : btn('Activate', () => mutate(`/admins/${r.id}/status`, 'POST', { status: 'active' })),
            btn('Delete', async () => { if (await confirmAction(`Delete ${r.email}?`)) mutate(`/admins/${r.id}`, 'DELETE', undefined, 'Deleted'); }, 'danger')])) }], d.rows));
  }

  /* ---------- About CEO ---------- */
  async function ceo(root) {
    const d = await api('/ceo');
    const fields = [['name', 'Name'], ['biography', 'Biography', 'textarea'], ['education', 'Education', 'textarea'], ['experience', 'Experience', 'textarea'], ['achievements', 'Achievements', 'textarea'], ['vision', 'Vision', 'textarea'], ['mission', 'Mission', 'textarea'], ['additional', 'Additional content', 'textarea']]
      .map(([key, label, type]) => ({ key, label, type, value: d[key] }));
    const put = (body, msg) => mutate('/ceo', 'PUT', body, msg);
    root.append(head('About CEO', can('ceo') ? btn(d.published ? 'Unpublish' : 'Publish', () => put({ published: !d.published }, 'Updated'), 'primary') : null),
      el('p', { class: 'muted' }, d.published ? 'Published at /about-ceo (subject to Page Visibility).' : 'Not published. Enter only real details.'),
      d.photoId ? el('img', { class: 'thumb', src: `/media/${d.photoId}`, alt: 'CEO photograph' }) : el('p', { class: 'muted' }, 'No photograph uploaded.'),
      can('ceo') ? [el('div', { class: 'row' }, btn('Upload photo', async () => { const u = await act(() => upload('ceo')); if (u) put({ photoId: u.id }, 'Photo saved'); }), d.photoId ? btn('Remove photo', () => put({ photoId: '' }, 'Removed'), 'danger') : null),
        el('div', { class: 'panel' }, form(fields, 'Save', async (v) => { await api('/ceo', { method: 'PUT', body: v }); toast('Saved'); }))] : '');
  }

  /* ---------- page visibility ---------- */
  async function visibility(root) {
    const d = await api('/visibility'), boxes = {};
    const group = (key, title) => el('div', { class: 'panel' }, el('h3', {}, title), Object.entries(d[key]).map(([k, label]) => {
      const box = (boxes[`${key}|${k}`] = el('input', { type: 'checkbox', checked: d.current[key]?.[k] !== false, disabled: !can('visibility') }));
      return el('label', {}, box, label);
    }));
    root.append(head('Page visibility', can('visibility') ? btn('Save changes', () => {
      const body = { pages: {}, sections: {}, components: {} };
      for (const [k, box] of Object.entries(boxes)) { const [g, name] = k.split('|'); body[g][name] = box.checked; }
      act(() => api('/visibility', { method: 'PUT', body }), 'Saved. The public site is updated.');
    }, 'primary') : null), el('p', { class: 'muted' }, 'Switched-off items disappear publicly and keep their content here. The home page is always available.'),
      el('div', { class: 'cols' }, group('pages', 'Public pages'), group('sections', 'Sections and promotions'), group('components', 'Profile components (all businesses)')));
  }

  /* ---------- enquiries ---------- */
  async function enquiries(root) {
    await listView(root, {
      title: 'Enquiries', filters: [{ key: 'q', label: 'Search' }, { key: 'status', label: 'Status', options: [['', 'All'], ['new', 'New'], ['in_progress', 'In progress'], ['closed', 'Closed']] }],
      load: (s) => api('/enquiries' + qs(s)),
      columns: () => [{ label: 'Received', render: (r) => when(r.created_at) }, { label: 'From', render: (r) => el('div', {}, r.name, el('br'), r.email, el('br'), r.phone) },
        { label: 'Message', render: (r) => el('div', {}, el('b', {}, r.subject), el('br'), r.message, r.notes ? el('p', { class: 'muted' }, `Notes: ${r.notes}`) : null) }, { label: 'Status', render: (r) => tag(r.status) },
        { label: 'Actions', render: (r) => el('div', { class: 'row' }, can('enquiries') ? btn('Update', async () => { const v = await ask('Update enquiry', [{ key: 'status', label: 'Status', type: 'select', options: ['new', 'in_progress', 'closed'], value: r.status }, { key: 'notes', label: 'Internal notes', type: 'textarea', value: r.notes }], 'Save'); if (v) mutate(`/enquiries/${r.id}`, 'PUT', v, 'Saved'); }) : null,
          can('enquiries', 3) ? btn('Delete', async () => { if (await confirmAction('Delete this enquiry?')) mutate(`/enquiries/${r.id}`, 'DELETE', undefined, 'Deleted'); }, 'danger') : null) }],
    });
  }

  /* ---------- activity logs ---------- */
  async function logs(root) {
    const state = { sort: 'ts', dir: 'desc' };
    await listView(root, {
      title: 'Activity logs', state,
      filters: [{ key: 'q', label: 'Search action, person or details' }, { key: 'actorType', label: 'Actor', options: [['', 'Everyone'], ['admin', 'Admins'], ['customer', 'Customers'], ['system', 'System']] }, { key: 'from', label: 'From', type: 'date' }, { key: 'to', label: 'To', type: 'date' }, { key: 'archived', label: 'Archive', options: [['', 'Current'], ['1', 'Archived']] }],
      load: (s) => api('/logs' + qs(s)),
      columns: (s, draw) => {
        const col = (label, key, render) => ({ label: `${label}${s.sort === key ? (s.dir === 'asc' ? ' ↑' : ' ↓') : ''}`, key, render, sort: () => { s.dir = s.sort === key && s.dir === 'desc' ? 'asc' : 'desc'; s.sort = key; s.page = 1; draw(); } });
        return [col('When', 'ts', (r) => when(r.ts)), col('Who', 'actor_name'), col('Action', 'action'), col('Entity', 'entity'), { label: 'Details', key: 'details' }, { label: 'IP', key: 'ip' },
          { label: '', render: (r) => el('div', { class: 'row' }, can('logs') ? btn(r.archived ? 'Restore' : 'Archive', () => mutate(`/logs/${r.id}/archive`, 'POST', { archived: !r.archived })) : null,
            r.critical ? el('span', { class: 'muted' }, 'protected') : can('logs', 3) ? btn('Delete', async () => { if (await confirmAction('Delete this log entry?')) mutate(`/logs/${r.id}`, 'DELETE'); }, 'danger') : null) }];
      },
    });
  }

  /* ---------- system status ---------- */
  async function status(root) {
    const d = await api('/status');
    const rows = [['Database', `${d.database.type} — connected (${d.database.latencyMs} ms)`], ['Node.js', d.node], ['Platform', d.platform], ['Uptime', `${d.uptimeSeconds} s`], ['Memory', `${d.memoryMB} MB`], ['Upload storage', d.storage], ['Email', d.emailConfigured ? 'configured' : 'not configured'], ['Migrations', d.migrations.map((m) => m.name).join(', ')]];
    root.append(head('System status', btn('Refresh', () => reload())), table([{ label: 'Item', key: 0 }, { label: 'Value', key: 1 }], rows));
  }

  /* ---------- settings + IP restrictions ---------- */
  async function settings(root) {
    const [d, ip] = await Promise.all([api('/settings'), api('/ip-blocks')]);
    const s = d.site, edit = can('settings');
    const site = [['title', 'Website title'], ['brandName', 'Brand name'], ['tagline', 'Tagline'], ['accent', 'Accent colour', 'color'], ['accent2', 'Second colour', 'color'], ['contactEmail', 'Contact email'], ['contactPhone', 'Contact phone'], ['whatsapp', 'WhatsApp'], ['address', 'Address', 'textarea'], ['instagram', 'Instagram URL'], ['facebook', 'Facebook URL'], ['youtube', 'YouTube URL'], ['linkedin', 'LinkedIn URL']]
      .map(([key, label, type]) => ({ key, label, type, value: s[key] }));
    const put = (body) => api('/settings', { method: 'PUT', body });
    const p = d.profileDefaults;
    const info = (title, pairs) => el('div', { class: 'panel' }, el('h3', {}, title), pairs.map(([k, v]) => el('p', {}, el('span', { class: 'muted' }, `${k}: `), String(v))));
    const block = async () => {
      const v = await ask('Block an address', [{ key: 'ip', label: 'IPv4, IPv6 or CIDR range' }, { key: 'reason', label: 'Reason' }], 'Block');
      if (v) mutate('/ip-blocks', 'POST', v, 'Blocked');
    };
    root.append(head('Settings'),
      el('div', { class: 'cols' },
        el('div', { class: 'panel' }, el('h3', {}, 'Website identity'), s.logoId ? el('img', { class: 'thumb', src: `/media/${s.logoId}`, alt: 'Logo' }) : el('p', { class: 'muted' }, 'Using the built-in Z mark.'),
          edit ? [el('div', { class: 'row' }, btn('Upload logo', async () => { const u = await act(() => upload('settings')); if (u) mutate('/settings', 'PUT', { site: { logoId: u.id } }, 'Logo saved'); }), s.logoId ? btn('Use built-in mark', () => mutate('/settings', 'PUT', { site: { logoId: '' } })) : null),
            form(site, 'Save', async (v) => { await put({ site: v }); toast('Saved'); })] : ''),
        el('div', {},
          el('div', { class: 'panel' }, el('h3', {}, 'Business profile and card defaults'), edit ? form([
            { key: 'preset', label: 'Profile theme', type: 'select', options: ['midnight', 'graphite', 'ivory', 'forest', 'rose'], value: p.preset },
            { key: 'buttonStyle', label: 'Button style', type: 'select', options: ['rounded', 'pill', 'square', 'outline'], value: p.buttonStyle },
            { key: 'header', label: 'Layout', type: 'select', options: ['centered', 'left', 'cover'], value: p.header },
            { key: 'size', label: 'New card design size', type: 'select', options: ['landscape', 'portrait', 'square'], value: d.cardDefaults.size }], 'Save', async ({ size, ...v }) => { await put({ profileDefaults: v, cardDefaults: { size } }); toast('Saved'); }) : '',
            el('p', {}, el('a', { href: '#/visibility' }, 'Public page settings →'))),
          info('Email', [['Configured', d.email.configured ? `yes (${d.email.host}, from ${d.email.from})` : 'no — set SMTP_HOST etc. in .env']]),
          edit ? btn('Send test email to me', async () => { const r = await act(() => api('/settings/test-email', { method: 'POST', body: {} })); showDelivery(r); }) : '',
          info('Storage', [['Driver', d.storage.driver], ['Image limit', `${d.storage.maxImageMB} MB`], ['Video limit', `${d.storage.maxVideoMB} MB`]]),
          info('Database', [['Type', d.database.type]]),
          info('Security', [['Base URL', d.security.baseUrl], ['HTTPS', d.security.https ? 'yes' : 'no'], ['Production mode', d.security.production ? 'yes' : 'no'], ['Trusted proxies', d.security.trustProxy], ['Admin session', `${d.security.adminSessionHours} h`]]),
          info('Sign-in providers', d.oauth.map((o) => [o.name, o.configured ? 'configured' : `missing ${o.missing.join(', ')}; callback ${o.callback}`])))),
      el('h2', {}, 'Email delivery log'), table([{ label: 'When', render: (r) => when(r.created_at) }, { label: 'To', key: 'recipient' }, { label: 'Subject', key: 'subject' }, { label: 'Status', render: (r) => tag(r.status) }, { label: 'Error', key: 'error' }], d.email.log, 'No email attempted yet.'),
      el('h2', {}, 'IP restrictions'), el('p', { class: 'muted' }, `Your address: ${ip.yourIp}. Addresses can be dynamic or shared by many people.`), edit ? btn('Block address', block, 'primary') : '',
      el('input', { type: 'search', placeholder: 'Filter blocked addresses', oninput: (e) => { const q = e.target.value.toLowerCase(); drawIp(ip.rows.filter((r) => `${r.ip} ${r.reason} ${r.admin_name}`.toLowerCase().includes(q))); } }),
      el('div', { id: 'iplist' }));
    function drawIp(rows) {
      root.querySelector('#iplist').replaceChildren(table([{ label: 'Address', key: 'ip' }, { label: 'Reason', key: 'reason' }, { label: 'By', key: 'admin_name' }, { label: 'When', render: (r) => when(r.created_at) },
        { label: '', render: (r) => el('div', { class: 'row' }, ip.geolocation ? btn('Locate', async () => { const g = await act(() => api(`/ip-lookup?ip=${encodeURIComponent(r.ip)}`)); if (g) toast(`${g.city}, ${g.region}, ${g.country} (approximate)`); }) : null, edit ? btn('Unblock', () => mutate(`/ip-blocks/${r.id}`, 'DELETE', undefined, 'Unblocked')) : null) }], rows, 'No blocked addresses.'));
    }
    drawIp(ip.rows);
  }

  return { init(user, onReload) { me = user; reload = onReload; }, overview, businesses, cards, sales, qr, analytics, customers, ceo, visibility, enquiries, logs, status, settings, admins };
})();
