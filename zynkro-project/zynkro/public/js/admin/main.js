'use strict';
(async () => {
  const { el, api, act, form, modal } = UI;
  const app = document.getElementById('app');
  const me = await api('/me');
  UI.setCsrf(me.csrf);
  const NAV = [['overview', 'Overview'], ['businesses', 'Businesses'], ['cards', 'NFC Cards'], ['sales', 'Sales'], ['qr', 'QR'], ['design', 'Design Studio'], ['analytics', 'Analytics'], ['customers', 'Customers'],
    ['ceo', 'About CEO'], ['visibility', 'Page Visibility'], ['enquiries', 'Enquiries'], ['logs', 'Activity Logs'], ['status', 'System Status'], ['settings', 'Settings'], ['admins', 'Admin Management']]
    .filter(([k]) => me.permissions[k] >= 1);

  const side = el('nav', { class: 'side' }, el('div', { class: 'logo' }, 'ZYNKRO'), NAV.map(([k, label]) => el('a', { href: `#/${k}`, 'data-key': k }, label)));
  const content = el('main', { class: 'content' });
  const search = el('input', { type: 'search', placeholder: 'Search businesses…', 'aria-label': 'Search businesses', hidden: !(me.permissions.businesses >= 1),
    onkeydown: (e) => { if (e.key === 'Enter') { location.hash = `#/businesses?q=${encodeURIComponent(search.value)}`; route(); } } });
  const signOut = async () => { await act(() => api('/logout', { method: 'POST', body: {} })); location.href = '/admin/login'; };
  const changePassword = () => {
    const m = modal('Change password', form([{ key: 'current', label: 'Current password', type: 'password' }, { key: 'password', label: 'New password', type: 'password' }], 'Change',
      async (v) => { await api('/password', { method: 'POST', body: v }); m.close(); UI.toast('Password changed'); }));
  };
  const menu = el('div', { class: 'menu', hidden: true }, el('span', { class: 'muted' }, me.admin.email), el('button', { onclick: changePassword }, 'Change password'), el('button', { onclick: signOut }, 'Sign out'));
  const who = el('div', { class: 'who' }, el('button', { onclick: () => { menu.hidden = !menu.hidden; } }, `${me.admin.name}${me.admin.chief ? ' · Chief' : ''} ▾`), menu);
  app.replaceChildren(el('div', { class: 'shell' }, side, el('div', { style: 'min-width:0' },
    el('header', { class: 'topbar' }, el('button', { class: 'hamb', onclick: () => side.classList.toggle('open'), 'aria-label': 'Menu' }, '☰'), search, who), content)));

  let turn = 0;
  async function route() {
    const [path, query] = location.hash.replace(/^#\//, '').split('?');
    const [key, id] = path.split('/');
    const page = NAV.some(([k]) => k === key) ? key : NAV[0]?.[0];
    for (const a of side.querySelectorAll('a')) a.classList.toggle('on', a.dataset.key === page);
    side.classList.remove('open'); menu.hidden = true;
    document.querySelectorAll('dialog[open]').forEach((d) => d.close());
    const mine = ++turn, holder = el('div');
    // Screens pass grouped and optional children; flatten them and drop empty ones.
    holder.append = (...kids) => Element.prototype.append.call(holder, ...kids.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false));
    content.replaceChildren(holder);
    if (!page) { holder.append(el('p', {}, 'Your account has no modules enabled. Ask the Chief Admin for access.')); return; }
    try {
      if (page === 'design') await Studio.view(holder, me.permissions.design >= 2, me.permissions.design >= 3);
      else await Views[page](holder, id, new URLSearchParams(query).get('q'));
    } catch (e) { if (mine === turn) holder.append(el('p', { class: 'error' }, e.message)); }
  }
  Views.init(me, () => { const y = window.scrollY; route().then(() => window.scrollTo(0, y)); });
  window.addEventListener('hashchange', route);
  route();
})();
