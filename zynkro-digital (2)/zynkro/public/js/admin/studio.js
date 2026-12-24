'use strict';
/* NFC card design studio. Units are millimetres, so SVG export and printing are true to size. */
const Studio = (() => {
  const { el, api, act, toast, ask, confirmAction, upload, modal } = UI;
  const NS = 'http://www.w3.org/2000/svg';
  const SIZES = { landscape: [85.6, 54, 'Landscape 85.6 × 54'], portrait: [54, 85.6, 'Portrait 54 × 85.6'], square: [50, 50, 'Square 50 × 50'] };
  const FONTS = ['Segoe UI, sans-serif', 'Arial, sans-serif', 'Georgia, serif', 'Times New Roman, serif', 'Courier New, monospace', 'Verdana, sans-serif', 'Trebuchet MS, sans-serif', 'Impact, sans-serif'];
  const SOCIAL = { facebook: '#1877f2', instagram: 'instagram', youtube: '#ff0000', whatsapp: '#25d366', google: '', linkedin: '#0a66c2' };
  const CATEGORY = ['shop', 'hospital', 'clinic', 'doctor', 'pharmacy', 'restaurant', 'cafe', 'hotel', 'mall', 'grocery', 'bakery', 'salon', 'school', 'college', 'office', 'factory', 'gym', 'automobile', 'realestate', 'travel'];
  const QR_STYLES = ['square', 'rounded', 'double-line', 'gradient', 'neon', 'multicolour', 'corner-brackets', 'custom-border'];
  let serial = 0;
  const uid = () => Math.random().toString(36).slice(2, 10);

  function node(tag, attrs = {}, ...kids) {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) if (v !== undefined) n.setAttribute(k, v);
    n.append(...kids);
    return n;
  }
  function gradient(defs, stops, angle = 45) {
    const id = `g${++serial}`, a = (angle * Math.PI) / 180;
    defs.append(node('linearGradient', { id, x1: 0.5 - Math.cos(a) / 2, y1: 0.5 - Math.sin(a) / 2, x2: 0.5 + Math.cos(a) / 2, y2: 0.5 + Math.sin(a) / 2 },
      ...stops.map((c, i) => node('stop', { offset: i / (stops.length - 1), 'stop-color': c }))));
    return `url(#${id})`;
  }
  function iconNode(name, x, y, w, h, color, defs) {
    const def = window.ICONS[name] || window.ICONS.link;
    const fill = color === 'instagram' ? gradient(defs, ['#f09433', '#dc2743', '#bc1888'], -45) : color || 'currentColor';
    const s = node('svg', { x, y, width: w, height: h, viewBox: def.viewBox, fill, color: fill, preserveAspectRatio: 'xMidYMid meet' });
    s.innerHTML = def.body; // static markup from the bundled icon library
    return s;
  }
  const fill = (text, ctx) => String(text).replace(/\{\{(\w+)\}\}/g, (m, k) => ctx[k] ?? m);
  const textNode = (value, x, y, size, extra = {}) => { const t = node('text', { x, y, 'font-size': size, 'font-family': FONTS[0], ...extra }); t.textContent = value; return t; };

  const DRAW = {
    text(e, g, defs, ctx) {
      const anchor = { left: 'start', center: 'middle', right: 'end' }[e.align || 'left'];
      const x = anchor === 'start' ? 0 : anchor === 'middle' ? e.w / 2 : e.w;
      fill(e.text, ctx).split('\n').forEach((line, i) => g.append(textNode(line, x, e.fontSize * (0.95 + i * 1.2), e.fontSize,
        { fill: e.color, 'font-family': e.font, 'font-weight': e.bold ? 700 : 400, 'text-anchor': anchor })));
    },
    rect(e, g) { g.append(node('rect', { width: e.w, height: e.h, rx: e.radius || 0, fill: e.fill, stroke: e.stroke, 'stroke-width': e.strokeW || 0 })); },
    ellipse(e, g) { g.append(node('ellipse', { cx: e.w / 2, cy: e.h / 2, rx: e.w / 2, ry: e.h / 2, fill: e.fill, stroke: e.stroke, 'stroke-width': e.strokeW || 0 })); },
    line(e, g) { g.append(node('rect', { y: e.h / 2 - e.strokeW / 2, width: e.w, height: e.strokeW, fill: e.stroke })); },
    icon(e, g, defs) { g.append(iconNode(e.name, 0, 0, e.w, e.h, e.color, defs)); },
    image(e, g, defs, ctx) {
      const src = e.src === '{{business_logo}}' ? ctx.business_logo : e.src;
      if (src) g.append(node('image', { href: ctx.assets?.[src] || src, width: e.w, height: e.h, preserveAspectRatio: 'xMidYMid meet' }));
      else { g.append(node('rect', { width: e.w, height: e.h, rx: 2, fill: '#ffffff', opacity: 0.12, stroke: '#8d99bd', 'stroke-width': 0.3 })); g.append(textNode('LOGO', e.w / 2, e.h / 2 + 1, 3, { fill: '#8d99bd', 'text-anchor': 'middle' })); }
    },
    nfc(e, g, defs) {
      const iconH = e.label ? e.h * 0.72 : e.h;
      g.append(iconNode('nfc', 0, 0, e.w, iconH, e.color, defs));
      if (e.label) g.append(textNode('NFC', e.w / 2, e.h, e.h * 0.24, { fill: e.color, 'text-anchor': 'middle', 'font-weight': 700 }));
    },
    qr(e, g, defs, ctx) {
      let q;
      try { q = QR.encode(fill(e.data, ctx), 'Q'); } catch { return; }
      const n = q.size + 8, side = Math.min(e.w, e.h), style = e.style || 'square';
      const inset = ['square', 'rounded', 'gradient', 'multicolour'].includes(style) ? 0 : side * 0.07;
      const box = node('svg', { x: (e.w - side) / 2, y: (e.h - side) / 2, width: side, height: side, viewBox: `0 0 ${side} ${side}`, overflow: 'visible' });
      const inner = side - inset * 2;
      // white plate keeps the 4-module quiet zone; decorations are drawn outside it
      box.append(node('rect', { x: inset, y: inset, width: inner, height: inner, rx: style === 'rounded' ? (inner / n) * 2 : 0, fill: '#ffffff' }));
      const colour = style === 'gradient' ? gradient(defs, ['#0b2a7a', '#4c1d95']) : style === 'multicolour' ? gradient(defs, ['#9f1239', '#1e3a8a', '#065f46', '#6b21a8']) : '#0a0f1f';
      const code = node('svg', { x: inset, y: inset, width: inner, height: inner, viewBox: `0 0 ${n} ${n}` });
      code.append(node('path', { d: QR.path(q, 4, style === 'rounded'), fill: colour }));
      box.append(code);
      const frame = (pad, stroke, width, rx = 1) => box.append(node('rect', { x: pad, y: pad, width: side - pad * 2, height: side - pad * 2, rx, fill: 'none', stroke, 'stroke-width': width }));
      if (style === 'double-line') { frame(side * 0.008, e.accent, side * 0.016); frame(side * 0.043, e.accent, side * 0.008); }
      if (style === 'neon') { const c = gradient(defs, ['#2f7bff', '#8b5cf6']); box.append(node('rect', { x: inset / 2, y: inset / 2, width: side - inset, height: side - inset, rx: 2, fill: 'none', stroke: c, 'stroke-width': inset * 0.9, opacity: 0.3 })); frame(inset / 2, c, side * 0.022, 2); }
      if (style === 'custom-border') frame(inset / 2, e.accent, Math.min(inset * 0.9, side * (e.borderW || 3) / 100), 1.5);
      if (style === 'corner-brackets') { const L = side * 0.2, w = side * 0.03, p = w / 2; box.append(node('path', { d: `M${p} ${L}V${p}H${L}M${side - L} ${p}H${side - p}V${L}M${side - p} ${side - L}V${side - p}H${side - L}M${L} ${side - p}H${p}V${side - L}`, fill: 'none', stroke: e.accent, 'stroke-width': w })); }
      g.append(box);
    },
    barcode(e, g, defs, ctx) {
      const c = Code128.path(ctx.site_url, 40);
      const label = e.showText ? Math.min(3, e.h * 0.22) : 0;
      g.append(node('rect', { width: e.w, height: e.h, fill: '#ffffff' }));
      g.append(node('svg', { y: e.h * 0.06, width: e.w, height: e.h * 0.88 - label, viewBox: `0 0 ${c.width} ${c.height}`, preserveAspectRatio: 'none' }, node('path', { d: c.d, fill: '#000000' })));
      if (label) g.append(textNode(ctx.site_url.replace(/^https?:\/\/|\/$/g, ''), e.w / 2, e.h - label * 0.25, label, { fill: '#000000', 'text-anchor': 'middle' }));
    },
    google(e, g, defs, ctx) {
      const W = 60, H = 24, s = node('svg', { width: e.w, height: e.h, viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'xMidYMid meet' });
      s.append(node('rect', { width: W, height: H, rx: 4, fill: '#ffffff' }));
      s.append(e.logo ? node('image', { href: ctx.assets?.[e.logo] || e.logo, x: 4, y: 4, width: 16, height: 16, preserveAspectRatio: 'xMidYMid meet' }) : iconNode('google', 4, 4, 16, 16, '', defs));
      s.append(textNode(e.line1, 23, 11.5, 7, { fill: '#3c4043', 'font-weight': 700 }), textNode(e.line2, 23, 18.5, 4.2, { fill: '#5f6368' }));
      g.append(s);
    },
  };

  function render(design, sideName, ctx) {
    const { w, h } = design.size, side = design[sideName], defs = node('defs');
    const svg = node('svg', { xmlns: NS, viewBox: `0 0 ${w} ${h}` }, defs);
    const bg = side.bg;
    svg.append(node('rect', { width: w, height: h, fill: bg.type === 'gradient' ? gradient(defs, [bg.c1, bg.c2], bg.angle) : bg.c1 }));
    const art = node('svg', { x: 0, y: 0, width: w, height: h, viewBox: `0 0 ${w} ${h}` });
    for (const e of side.elements) {
      const g = node('g', { transform: `translate(${e.x} ${e.y}) rotate(${e.rot || 0} ${e.w / 2} ${e.h / 2})`, 'data-id': e.id });
      DRAW[e.type]?.(e, g, defs, ctx);
      art.append(g);
    }
    svg.append(art);
    return svg;
  }

  const make = (type, props) => ({ id: uid(), type, x: 5, y: 5, w: 15, h: 15, rot: 0, ...props });
  function defaults(preset = 'landscape') {
    const [w, h] = SIZES[preset], tall = h > w, sq = w === h;
    const bg = { type: 'gradient', c1: '#050816', c2: '#1a1250', angle: 40 };
    const q = tall ? 30 : sq ? 21 : 24;
    const front = tall ? [
      make('image', { src: '{{business_logo}}', x: (w - 22) / 2, y: 7, w: 22, h: 22 }), make('text', { text: '{{business_name}}', x: 3, y: 33, w: w - 6, h: 7, fontSize: 4.6, color: '#ffffff', font: FONTS[0], bold: true, align: 'center' }),
      make('qr', { data: '{{qr_url}}', style: 'square', accent: '#2f7bff', x: (w - q) / 2, y: 44, w: q, h: q }), make('nfc', { x: (w - 9) / 2, y: h - 10, w: 9, h: 8, color: '#8fb6ff', label: false }),
    ] : [
      make('image', { src: '{{business_logo}}', x: 5, y: 5, w: sq ? 14 : 18, h: sq ? 14 : 18 }), make('nfc', { x: w - 14, y: 5, w: 9, h: 9, color: '#8fb6ff', label: true }),
      make('text', { text: '{{business_name}}', x: 5, y: h - (sq ? 12 : 14), w: w - q - 14, h: 8, fontSize: sq ? 3.4 : 4.8, color: '#ffffff', font: FONTS[0], bold: true, align: 'left' }),
      make('qr', { data: '{{qr_url}}', style: 'square', accent: '#2f7bff', x: w - q - 4, y: h - q - 4, w: q, h: q }),
    ];
    const back = [make('text', { text: '{{card_id}}', x: 3, y: h - 9, w: w - 6, h: 5, fontSize: 3.6, color: '#c7d2fe', font: 'Courier New, monospace', bold: true, align: 'center' })];
    return { size: { preset, w, h }, front: { bg: { ...bg }, elements: front }, back: { bg: { ...bg }, elements: back } };
  }

  /* Replace media URLs with data URLs so exported files are self-contained. */
  const assetCache = {};
  async function embed(design, ctxs) {
    const urls = new Set();
    for (const side of ['front', 'back']) for (const e of design[side].elements) {
      if (e.src === '{{business_logo}}') ctxs.forEach((c) => c.business_logo && urls.add(c.business_logo));
      else if (e.src) urls.add(e.src);
      if (e.logo) urls.add(e.logo);
    }
    for (const u of urls) {
      if (assetCache[u] || u.startsWith('data:')) continue;
      const res = await fetch(u);
      if (!res.ok) throw new Error('An image in this design could not be loaded.');
      const blob = await res.blob();
      assetCache[u] = await new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(blob); });
    }
    return assetCache;
  }
  async function svgString(design, side, ctx, pxWidth) {
    const assets = await embed(design, [ctx]);
    const svg = render(design, side, { ...ctx, assets });
    const { w, h } = design.size;
    svg.setAttribute('width', pxWidth || `${w}mm`); svg.setAttribute('height', pxWidth ? Math.round((pxWidth * h) / w) : `${h}mm`);
    return new XMLSerializer().serializeToString(svg);
  }
  async function pngBlob(design, side, ctx, dpi = 600) {
    const px = Math.round((design.size.w / 25.4) * dpi), ph = Math.round((px * design.size.h) / design.size.w);
    const url = URL.createObjectURL(new Blob([await svgString(design, side, ctx, px)], { type: 'image/svg+xml' }));
    const img = new Image();
    await new Promise((ok, bad) => { img.onload = ok; img.onerror = () => bad(new Error('Could not render the image.')); img.src = url; });
    const canvas = el('canvas', { width: px, height: ph });
    canvas.getContext('2d').drawImage(img, 0, 0, px, ph);
    URL.revokeObjectURL(url);
    return new Promise((r) => canvas.toBlob(r, 'image/png'));
  }
  const download = (blob, name) => { const a = el('a', { href: URL.createObjectURL(blob), download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };

  /* Builds print-only DOM. layout: "card" = one card per page at exact size, "a4" = sheets with cut gaps. */
  async function buildPrint(design, ctxs, sides, layout) {
    document.getElementById('print-root')?.remove(); document.getElementById('print-style')?.remove();
    const assets = await embed(design, ctxs), { w, h } = design.size;
    const face = (ctx, side) => { const s = render(design, side, { ...ctx, assets }); s.setAttribute('width', `${w}mm`); s.setAttribute('height', `${h}mm`); return s; };
    const root = el('div', { id: 'print-root' });
    let pageCss;
    if (layout === 'card') {
      for (const ctx of ctxs) for (const side of sides) root.append(el('div', { class: 'pg' }, face(ctx, side)));
      pageCss = `@page{size:${w}mm ${h}mm;margin:0}#print-root .pg{width:${w}mm;height:${h}mm;overflow:hidden}`;
    } else {
      const gap = 4, cols = Math.floor((190 + gap) / (w + gap)), rows = Math.floor((276 + gap) / (h + gap));
      if (!cols || !rows) throw new Error('This size does not fit on A4. Use one card per page.');
      for (let i = 0; i < ctxs.length; i += cols * rows) for (const side of sides) {
        const sheet = el('div', { class: 'pg' });
        ctxs.slice(i, i + cols * rows).forEach((ctx, n) => {
          const c = side === 'back' ? cols - 1 - (n % cols) : n % cols; // mirrored for duplex alignment
          sheet.append(el('div', { style: `position:absolute;left:${c * (w + gap)}mm;top:${Math.floor(n / cols) * (h + gap)}mm;width:${w}mm;height:${h}mm` }, face(ctx, side)));
        });
        root.append(sheet);
      }
      pageCss = `@page{size:A4;margin:10mm}#print-root .pg{position:relative;width:190mm;height:276mm;overflow:hidden}`;
    }
    const style = el('style', { id: 'print-style' }, `#print-root{display:none}@media print{${pageCss}
      html,body{margin:0!important;padding:0!important;background:#fff!important;min-height:0!important}body>*:not(#print-root){display:none!important}
      #print-root{display:block}#print-root .pg{break-after:page}#print-root .pg:last-child{break-after:auto}#print-root svg{display:block}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}}`);
    document.head.append(style); document.body.append(root);
  }

  async function view(root, canEdit, canDelete) {
    const [data, list] = await Promise.all([api('/design/data'), api('/templates')]);
    let design = defaults(data.defaultSize), side = 'front', selected = null, templateId = null, templateName = 'Untitled';
    let past = [], future = [], snapshot = JSON.stringify(design);
    const preview = { business: data.businesses[0]?.id || '', card: '' };
    const siteUrl = `${data.baseUrl}/`;
    const context = (cardCode = preview.card, businessId = preview.business) => {
      const card = data.cards.find((c) => c.code === cardCode);
      const b = data.businesses.find((x) => x.id === (card?.business_id || businessId));
      const code = card?.code || 'ZYN-0000';
      return { business_name: b?.name || 'Business name', card_id: code, qr_url: `${data.baseUrl}/q/${code}`, site_url: siteUrl, business_logo: b?.logo_id ? `/media/${b.logo_id}` : '' };
    };
    const stage = el('div', { class: 'stage' }), props = el('aside', { 'aria-label': 'Properties' }), tools = el('aside', { 'aria-label': 'Tools' });
    const elements = () => design[side].elements;
    const current = () => elements().find((e) => e.id === selected);

    function commit() {
      const now = JSON.stringify(design);
      if (now === snapshot) return;
      past.push(snapshot); if (past.length > 100) past.shift();
      snapshot = now; future = [];
    }
    function travel(from, to) {
      if (!from.length) return;
      to.push(snapshot); snapshot = from.pop(); design = JSON.parse(snapshot);
      if (!current()) selected = null;
      drawAll();
    }
    const undo = () => travel(past, future), redo = () => travel(future, past);
    const change = (fn) => { fn(); commit(); drawStage(); };

    let svg;
    function drawStage() {
      svg = render(design, side, context());
      const e = current(), { w } = design.size, r = w / 70;
      if (e && canEdit) {
        const g = node('g', { transform: `translate(${e.x} ${e.y}) rotate(${e.rot || 0} ${e.w / 2} ${e.h / 2})` },
          node('rect', { width: e.w, height: e.h, fill: 'none', stroke: '#2f7bff', 'stroke-width': w / 300, 'stroke-dasharray': '1 .6', 'pointer-events': 'none' }),
          node('line', { x1: e.w / 2, y1: 0, x2: e.w / 2, y2: -r * 3, stroke: '#2f7bff', 'stroke-width': w / 300 }),
          node('circle', { cx: e.w / 2, cy: -r * 3, r, class: 'handle', 'data-handle': 'rotate', 'stroke-width': w / 300 }),
          node('rect', { x: e.w - r, y: e.h - r, width: r * 2, height: r * 2, class: 'handle', 'data-handle': 'resize', 'stroke-width': w / 300 }));
        svg.append(g);
      }
      svg.addEventListener('pointerdown', startDrag);
      stage.replaceChildren(svg);
    }
    const point = (ev, matrix) => new DOMPoint(ev.clientX, ev.clientY).matrixTransform(matrix);
    function startDrag(ev) {
      const handle = ev.target.dataset?.handle, hit = ev.target.closest?.('[data-id]');
      if (!handle) {
        const id = hit?.getAttribute('data-id') || null;
        if (id !== selected) { selected = id; drawProps(); }
      }
      const e = current();
      drawStage();
      if (!e || !canEdit) return;
      ev.preventDefault();
      const matrix = svg.getScreenCTM().inverse(), start = point(ev, matrix), o = { ...e };
      const move = (m) => {
        const p = point(m, matrix), dx = p.x - start.x, dy = p.y - start.y;
        const round = (v) => Math.round(v * 10) / 10;
        if (handle === 'rotate') {
          const deg = (Math.atan2(p.y - (o.y + o.h / 2), p.x - (o.x + o.w / 2)) * 180) / Math.PI + 90;
          e.rot = m.shiftKey ? Math.round(deg) : Math.round(deg / 5) * 5;
        } else if (handle === 'resize') {
          const a = ((o.rot || 0) * Math.PI) / 180;
          let nw = Math.max(2, o.w + dx * Math.cos(a) + dy * Math.sin(a)), nh = Math.max(1, o.h - dx * Math.sin(a) + dy * Math.cos(a));
          if (['image', 'qr', 'icon', 'nfc', 'google'].includes(o.type)) nh = (nw * o.h) / o.w; // keep aspect ratio
          if (o.type === 'text') e.fontSize = round(Math.max(1, (o.fontSize * nh) / o.h));
          const cx = o.x + o.w / 2 + ((nw - o.w) * Math.cos(a) - (nh - o.h) * Math.sin(a)) / 2;
          const cy = o.y + o.h / 2 + ((nw - o.w) * Math.sin(a) + (nh - o.h) * Math.cos(a)) / 2;
          Object.assign(e, { w: round(nw), h: round(nh), x: round(cx - nw / 2), y: round(cy - nh / 2) });
        } else Object.assign(e, { x: round(o.x + dx), y: round(o.y + dy) });
        drawStage();
      };
      const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); commit(); drawProps(); };
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
    }

    const field = (label, value, type, onchange, options) => {
      let input;
      if (options) { input = el('select', {}, options.map((o) => { const [v, t] = Array.isArray(o) ? o : [o, o]; return el('option', { value: v }, t); })); input.value = value; }
      else if (type === 'textarea') input = el('textarea', { rows: 3, value });
      else if (type === 'checkbox') input = el('input', { type, checked: !!value });
      else input = el('input', { type, value: type === 'number' ? Math.round(value * 100) / 100 : value, step: type === 'number' ? 'any' : undefined });
      input.disabled = !canEdit && !label.startsWith('Preview');
      input.addEventListener(type === 'color' || type === 'text' || type === 'textarea' ? 'input' : 'change', () => {
        if (type === 'number' && input.value === '') return;
        onchange(type === 'number' ? Number(input.value) : type === 'checkbox' ? input.checked : input.value);
      });
      return el('label', {}, label, input);
    };
    function drawProps() {
      const top = props.scrollTop, e = current();
      const set = (k) => (v) => change(() => { e[k] = v; });
      const kids = [el('h3', {}, e ? `${e.type} properties` : 'Background')];
      if (!e) {
        const bg = design[side].bg;
        const bgSet = (k) => (v) => change(() => { bg[k] = v; });
        kids.push(field('Style', bg.type, '', bgSet('type'), ['solid', 'gradient']), field('Colour', bg.c1, 'color', bgSet('c1')), field('Second colour', bg.c2, 'color', bgSet('c2')), field('Gradient angle', bg.angle, 'number', bgSet('angle')), el('p', { class: 'muted' }, 'Select an element on the card to edit it.'));
      } else {
        if (e.type === 'text') kids.push(field('Text ({{business_name}}, {{card_id}})', e.text, 'textarea', set('text')), field('Font', e.font, '', set('font'), FONTS.map((f) => [f, f.split(',')[0]])), field('Font size (mm)', e.fontSize, 'number', set('fontSize')), field('Colour', e.color, 'color', set('color')), field('Align', e.align, '', set('align'), ['left', 'center', 'right']), field('Bold', e.bold, 'checkbox', set('bold')));
        if (e.type === 'rect' || e.type === 'ellipse') kids.push(field('Fill', e.fill, 'color', set('fill')), field('Border colour', e.stroke, 'color', set('stroke')), field('Border width', e.strokeW, 'number', set('strokeW')), e.type === 'rect' ? field('Corner radius', e.radius, 'number', set('radius')) : '');
        if (e.type === 'line') kids.push(field('Colour', e.stroke, 'color', set('stroke')), field('Thickness', e.strokeW, 'number', (v) => change(() => { e.strokeW = Math.max(0.1, v); e.h = Math.max(e.h, v); })));
        if (e.type === 'icon' && !(e.name in SOCIAL)) kids.push(field('Colour', e.color, 'color', set('color')), field('Icon', e.name, '', set('name'), CATEGORY));
        if (e.type === 'nfc') kids.push(field('Colour', e.color, 'color', set('color')), field('Show "NFC" text', e.label, 'checkbox', set('label')));
        if (e.type === 'qr') kids.push(field('Content', e.data, 'text', set('data')), field('Decoration', e.style, '', set('style'), QR_STYLES), field('Decoration colour', e.accent, 'color', set('accent')), field('Custom border width (%)', e.borderW || 3, 'number', set('borderW')), el('p', { class: 'muted' }, '{{qr_url}} is the card\'s permanent QR link. Test-scan a printed proof.'));
        if (e.type === 'barcode') kids.push(field('Show address text', e.showText, 'checkbox', set('showText')), el('p', { class: 'muted' }, `Universal Code 128 for ${siteUrl}. The same on every card.`));
        if (e.type === 'google') kids.push(field('Heading', e.line1, 'text', set('line1')), field('Review text', e.line2, 'text', set('line2')), canEdit ? el('button', { onclick: async () => { const u = await act(() => upload('design')); if (u) { change(() => { e.logo = u.url; }); } } }, 'Use official logo file') : '');
        kids.push(field('X (mm)', e.x, 'number', set('x')), field('Y (mm)', e.y, 'number', set('y')), field('Width', e.w, 'number', (v) => change(() => { e.w = Math.max(1, v); })), field('Height', e.h, 'number', (v) => change(() => { e.h = Math.max(1, v); })), field('Rotation°', e.rot, 'number', set('rot')));
        if (canEdit) kids.push(el('div', {}, el('button', { onclick: duplicate }, 'Duplicate'), el('button', { onclick: remove, class: 'danger' }, 'Delete'),
          el('button', { onclick: () => reorder(1) }, 'Forward'), el('button', { onclick: () => reorder(-1) }, 'Backward')));
      }
      props.replaceChildren(...kids.filter(Boolean)); props.scrollTop = top;
    }
    function duplicate() { const e = current(); if (!e) return; const copy = { ...e, id: uid(), x: e.x + 2, y: e.y + 2 }; elements().push(copy); selected = copy.id; commit(); drawAll(); }
    function remove() { if (!current()) return; design[side].elements = elements().filter((x) => x.id !== selected); selected = null; commit(); drawAll(); }
    function reorder(d) {
      const list = elements(), i = list.findIndex((x) => x.id === selected), j = i + d;
      if (i < 0 || j < 0 || j >= list.length) return;
      [list[i], list[j]] = [list[j], list[i]]; commit(); drawStage();
    }
    function add(type, extra) {
      const { w, h } = design.size;
      const e = make(type, extra); e.x = Math.round(((w - e.w) / 2) * 10) / 10; e.y = Math.round(((h - e.h) / 2) * 10) / 10;
      elements().push(e); selected = e.id; commit(); drawAll();
    }

    function drawTools() {
      const top = tools.scrollTop;
      const button = (text, fn, disabled) => el('button', { type: 'button', onclick: fn, disabled }, text);
      const addBtn = (text, fn) => button(text, fn, !canEdit);
      const image = (label) => addBtn(label, async () => {
        const u = await act(() => upload('design'));
        if (!u) return;
        const img = new Image(); img.src = u.url;
        await img.decode().catch(() => {});
        const ratio = img.naturalWidth ? img.naturalHeight / img.naturalWidth : 1;
        add('image', { src: u.url, w: 20, h: Math.round(200 * ratio) / 10 });
      });
      const iconSelect = el('select', { 'aria-label': 'Category icon', disabled: !canEdit, onchange: () => { if (iconSelect.value) add('icon', { name: iconSelect.value, color: '#ffffff', w: 10, h: 10 }); iconSelect.value = ''; } },
        el('option', { value: '' }, 'Add category icon…'), CATEGORY.map((c) => el('option', { value: c }, c)));
      const size = field('Preview size', design.size.preset, '', (v) => {
        if (v === 'custom') design.size.preset = 'custom';
        else { const [w, h] = SIZES[v]; const sx = w / design.size.w, sy = h / design.size.h; for (const s of ['front', 'back']) for (const e of design[s].elements) { const k = Math.min(sx, sy); e.x = (e.x + e.w / 2) * sx - (e.w * k) / 2; e.y = (e.y + e.h / 2) * sy - (e.h * k) / 2; e.w *= k; e.h *= k; if (e.fontSize) e.fontSize *= k; } design.size = { preset: v, w, h }; }
        commit(); drawAll();
      }, [...Object.entries(SIZES).map(([k, v]) => [k, v[2]]), ['custom', 'Custom']]);
      const dim = (label, key) => field(label, design.size[key], 'number', (v) => { if (v >= 20 && v <= 200) { design.size[key] = v; commit(); drawStage(); } else toast('Use 20–200 mm.', true); });
      const templates = el('select', { 'aria-label': 'Saved templates', onchange: async () => {
        if (!templates.value) { templateId = null; templateName = 'Untitled'; design = defaults(data.defaultSize); }
        else { const t = await act(() => api(`/templates/${templates.value}`)); if (!t) return; templateId = t.id; templateName = t.name; design = t.design; }
        selected = null; past = []; future = []; snapshot = JSON.stringify(design); drawAll();
      } }, el('option', { value: '' }, 'New design'), list.rows.map((t) => el('option', { value: t.id }, t.name)));
      templates.value = templateId || '';
      const refreshList = async () => { list.rows = (await api('/templates')).rows; drawTools(); };
      const save = async (asNew) => {
        let name = templateName;
        if (asNew || !templateId) { const v = await ask('Save template', [{ key: 'name', label: 'Template name', value: asNew && templateId ? `${templateName} (copy)` : templateName }], 'Save'); if (!v) return; name = v.name || 'Untitled'; }
        const r = await act(() => api(asNew || !templateId ? '/templates' : `/templates/${templateId}`, { method: asNew || !templateId ? 'POST' : 'PUT', body: { name, design } }), 'Template saved');
        if (r) { templateId = r.id || templateId; templateName = name; await refreshList(); }
      };
      const file = (ext) => `${context().card_id}-${side}.${ext}`;
      tools.replaceChildren(...[
        el('h3', {}, 'Template'), templates, button('Save', () => save(false), !canEdit), button('Duplicate', () => save(true), !canEdit),
        button('Delete', async () => { if (templateId && await confirmAction('Delete this template?')) { await act(() => api(`/templates/${templateId}`, { method: 'DELETE' }), 'Deleted'); templateId = null; templateName = 'Untitled'; await refreshList(); } }, !canDelete || !templateId),
        el('h3', {}, 'Side'), button(side === 'front' ? '● Front' : 'Front', () => { side = 'front'; selected = null; drawAll(); }), button(side === 'back' ? '● Back' : 'Back', () => { side = 'back'; selected = null; drawAll(); }),
        size, design.size.preset === 'custom' ? [dim('Width (mm)', 'w'), dim('Height (mm)', 'h')] : '',
        el('h3', {}, 'History'), button('Undo', undo), button('Redo', redo),
        el('h3', {}, 'Add'),
        addBtn('Text', () => add('text', { text: 'Your text', w: 30, h: 6, fontSize: 4, color: '#ffffff', font: FONTS[0], align: 'center' })),
        addBtn('Rectangle', () => add('rect', { w: 25, h: 12, fill: '#2f7bff', stroke: '#ffffff', strokeW: 0, radius: 2 })),
        addBtn('Circle', () => add('ellipse', { w: 14, h: 14, fill: '#8b5cf6', stroke: '#ffffff', strokeW: 0 })),
        addBtn('Line', () => add('line', { w: 40, h: 3, stroke: '#2f7bff', strokeW: 0.6 })),
        image('Upload logo'), image('Upload image'), addBtn('Business logo', () => add('image', { src: '{{business_logo}}', w: 18, h: 18 })),
        addBtn('QR code', () => add('qr', { data: '{{qr_url}}', style: 'square', accent: '#2f7bff', w: 24, h: 24 })),
        addBtn('NFC symbol', () => add('nfc', { w: 10, h: 10, color: '#8fb6ff', label: false })),
        addBtn('NFC + text', () => add('nfc', { w: 10, h: 12, color: '#8fb6ff', label: true })),
        addBtn('Barcode', () => add('barcode', { w: 50, h: 14, showText: true })),
        addBtn('Google Review', () => add('google', { w: 40, h: 16, line1: 'Google', line2: 'Review us on Google' })),
        el('h3', {}, 'Social icons'), Object.entries(SOCIAL).map(([n, c]) => addBtn(n, () => add('icon', { name: n, color: c, w: 9, h: 9 }))), iconSelect,
        el('h3', {}, 'Preview data'),
        field('Preview business', preview.business, '', (v) => { preview.business = v; preview.card = ''; drawAll(); }, [['', 'Sample'], ...data.businesses.map((b) => [b.id, b.name])]),
        field('Preview card', preview.card, '', (v) => { preview.card = v; drawStage(); }, [['', 'ZYN-0000 (sample)'], ...data.cards.map((c) => [c.code, c.code])]),
        el('h3', {}, 'Output'),
        button('Export PNG', () => act(async () => download(await pngBlob(design, side, context()), file('png')))),
        button('Export SVG', () => act(async () => download(new Blob([await svgString(design, side, context())], { type: 'image/svg+xml' }), file('svg')))),
        button('Print', printDialog)].flat(Infinity));
      tools.scrollTop = top;
    }
    function printDialog() {
      const picks = data.cards.map((c) => el('input', { type: 'checkbox', value: c.code, checked: c.code === preview.card }));
      const sides = el('select', {}, el('option', { value: 'both' }, 'Front and back'), el('option', { value: 'front' }, 'Front only'), el('option', { value: 'back' }, 'Back only'));
      const layout = el('select', {}, el('option', { value: 'card' }, 'One card per page, exact size'), el('option', { value: 'a4' }, 'A4 sheet'));
      const copies = el('input', { type: 'number', min: 1, max: 100, value: 1 });
      const m = modal('Print cards', el('div', {},
        el('label', {}, 'Cards (none selected = current preview)', el('div', { style: 'max-height:180px;overflow:auto' }, picks.map((p) => el('label', {}, p, p.value)))),
        el('label', {}, 'Sides', sides), el('label', {}, 'Layout', layout), el('label', {}, 'Copies of each', copies),
        el('p', { class: 'muted' }, 'In the print dialog keep scale at 100% and switch headers and footers off.'),
        el('button', { class: 'primary', onclick: () => act(async () => {
          const codes = picks.filter((p) => p.checked).map((p) => p.value);
          const base = codes.length ? codes.map((c) => context(c)) : [context()];
          const ctxs = base.flatMap((c) => Array(Math.min(100, Math.max(1, +copies.value || 1))).fill(c));
          await buildPrint(design, ctxs, sides.value === 'both' ? ['front', 'back'] : [sides.value], layout.value);
          m.close(); window.print();
        }) }, 'Print')));
    }
    const keys = (ev) => {
      if (!stage.isConnected) return window.removeEventListener('keydown', keys);
      if (ev.target.matches('input,textarea,select') || document.querySelector('dialog[open]') || !canEdit) return;
      const e = current();
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'z') { ev.preventDefault(); if (ev.shiftKey) redo(); else undo(); }
      else if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'y') { ev.preventDefault(); redo(); }
      else if (e && (ev.key === 'Delete' || ev.key === 'Backspace')) { ev.preventDefault(); remove(); }
      else if (e && ev.key.startsWith('Arrow')) { ev.preventDefault(); const d = ev.shiftKey ? 2 : 0.2; if (ev.key === 'ArrowLeft') e.x -= d; if (ev.key === 'ArrowRight') e.x += d; if (ev.key === 'ArrowUp') e.y -= d; if (ev.key === 'ArrowDown') e.y += d; commit(); drawStage(); drawProps(); }
    };
    window.addEventListener('keydown', keys);
    function drawAll() { drawStage(); drawProps(); drawTools(); }
    root.append(el('div', { class: 'head' }, el('h1', {}, 'Design studio'), canEdit ? '' : el('span', { class: 'muted' }, 'View only')), el('div', { class: 'studio' }, tools, stage, props));
    drawAll();
  }
  return { view, render, defaults, buildPrint, svgString, pngBlob };
})();
