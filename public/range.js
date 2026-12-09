// The Range view: a top-down sandbox, in metres, for Presence, minions in and out
// of it, minions' own presence, and skill areas such as explosion size.
// State lives on the board as board.range, so Claude can set it up from your cards.
import { state, saveBoard, on, h, $, uid, clamp, pinch } from './core.js';

const cv = $('#range-canvas'), ctx = cv.getContext('2d'), panel = $('#range-panel');
const view = { x: 0, y: 0, k: 34, fitted: false }; // k = pixels per metre
const COLORS = ['#e0823f', '#6fb6e8', '#a884d8', '#7fbf8a', '#d9503f', '#e6cf6a'];
const ANCHORS = { player: 'on you', target: 'at the target', minions: 'on each minion', enemies: 'on each enemy' };
let raf = 0, hover = null;

const DEFAULTS = () => ({
  presence: { base: 4, inc: 0 },
  minionPresence: { on: false, base: 4, inc: 0 },
  minions: [{ id: uid(), x: 2.5, y: -1.5 }, { id: uid(), x: -2, y: 2.5 }, { id: uid(), x: 5.5, y: 2 }],
  enemies: [{ id: uid(), x: 8, y: -2 }, { id: uid(), x: 9, y: 0.5 }, { id: uid(), x: 7.5, y: 1.5 }],
  target: { x: 8, y: 0 },
  areas: [{ id: uid(), name: 'Explosion', radius: 1.8, inc: 0, anchor: 'target', color: COLORS[0] }],
});
const R = () => (state.board.range ||= DEFAULTS());
// "increased Area of Effect" scales the area, so the radius grows with its square root
export const scaled = (base, inc) => Math.max(0, Number(base) || 0) * Math.sqrt(Math.max(0, 1 + (Number(inc) || 0) / 100));
const presenceR = () => scaled(R().presence.base, R().presence.inc);
const minionPresenceR = () => scaled(R().minionPresence.base, R().minionPresence.inc);
const dist = (a, b = { x: 0, y: 0 }) => Math.hypot(a.x - b.x, a.y - b.y);
const fmt = (v) => (Math.round(v * 10) / 10).toFixed(1);

function centres(area) {
  const r = R();
  if (area.anchor === 'player') return [{ x: 0, y: 0 }];
  if (area.anchor === 'minions') return r.minions;
  if (area.anchor === 'enemies') return r.enemies;
  return [r.target];
}

function stats() {
  const r = R(), pr = presenceR(), mpr = minionPresenceR();
  const inPresence = r.minions.filter((m) => dist(m) <= pr).length;
  const areas = r.areas.map((a) => {
    const rad = scaled(a.radius, a.inc), cs = centres(a);
    return { a, rad, enemies: r.enemies.filter((e) => cs.some((c) => c !== e && dist(e, c) <= rad) || (a.anchor === 'enemies' && rad > 0 && cs.includes(e))).length, minions: r.minions.filter((m) => cs.some((c) => c !== m && dist(m, c) <= rad)).length };
  });
  const youInMinionPresence = r.minionPresence.on ? r.minions.filter((m) => dist(m) <= mpr).length : 0;
  const enemiesInMinionPresence = r.minionPresence.on ? r.enemies.filter((e) => r.minions.some((m) => dist(e, m) <= mpr)).length : 0;
  return { pr, mpr, inPresence, areas, youInMinionPresence, enemiesInMinionPresence, enemiesInPresence: r.enemies.filter((e) => dist(e) <= pr).length };
}

// ---------- drawing ----------
const sx = (x) => view.x + x * view.k, sy = (y) => view.y + y * view.k;
function schedule() { if (!raf) raf = requestAnimationFrame(() => { raf = 0; draw(); }); }

function disc(x, y, rad, color, { fill = 0.1, dash, width = 1.5, label } = {}) {
  if (rad <= 0) return;
  ctx.beginPath(); ctx.arc(sx(x), sy(y), rad * view.k, 0, Math.PI * 2);
  ctx.globalAlpha = fill; ctx.fillStyle = color; ctx.fill();
  ctx.globalAlpha = 0.95; ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dash || []); ctx.stroke(); ctx.setLineDash([]);
  ctx.globalAlpha = 1;
  if (label) { ctx.font = '600 12px Inter, sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = color; ctx.fillText(label, sx(x), sy(y) - rad * view.k - 6); }
}

function draw() {
  const dpr = window.devicePixelRatio || 1, w = cv.clientWidth, ht = cv.clientHeight;
  if (!w) return;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(ht * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(ht * dpr); }
  if (!view.fitted) { view.x = w * 0.4; view.y = ht / 2; view.k = clamp(Math.min(w, ht) / 26, 12, 60); view.fitted = true; }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, ht);
  const r = R(), s = stats();

  // metre grid, heavier every 5 m
  const x0 = Math.floor(-view.x / view.k), x1 = Math.ceil((w - view.x) / view.k), y0 = Math.floor(-view.y / view.k), y1 = Math.ceil((ht - view.y) / view.k);
  for (const five of [false, true]) {
    if (!five && view.k < 14) continue;
    ctx.beginPath();
    for (let x = x0; x <= x1; x++) if ((x % 5 === 0) === five) { ctx.moveTo(sx(x), 0); ctx.lineTo(sx(x), ht); }
    for (let y = y0; y <= y1; y++) if ((y % 5 === 0) === five) { ctx.moveTo(0, sy(y)); ctx.lineTo(w, sy(y)); }
    ctx.strokeStyle = five ? 'rgba(200,168,106,.16)' : 'rgba(200,168,106,.055)'; ctx.lineWidth = 1; ctx.stroke();
  }
  ctx.font = '10px Inter, sans-serif'; ctx.fillStyle = 'rgba(143,134,118,.8)'; ctx.textAlign = 'left';
  for (let x = Math.ceil(x0 / 5) * 5; x <= x1; x += 5) if (x) ctx.fillText(`${Math.abs(x)} m`, sx(x) + 3, sy(0) - 4);

  // skill areas under everything else
  for (const { a, rad } of s.areas) for (const c of centres(a)) disc(c.x, c.y, rad, a.color || COLORS[0], { fill: 0.16, width: 2 });
  // area names sit under the lowest of their rings (an area on every enemy is named once, under the pack), on a dark
  // halo so they read over lines; a name steps down past other names and past the minion, enemy and target markers
  const taken = [];
  const r0 = R(), marks = [...(r0.minions || []), ...(r0.enemies || []), ...(r0.target ? [r0.target] : [])].map((m) => ({ x: sx(m.x), y: sy(m.y) }));
  for (const { a, rad } of s.areas) {
    const cs = centres(a);
    if (!cs.length || rad <= 0) continue;
    ctx.font = '600 12px Inter, sans-serif'; ctx.textAlign = 'center';
    const text = `${a.name || 'Area'} · ${fmt(rad)} m`, w = ctx.measureText(text).width;
    const x = cs.reduce((t, c) => t + sx(c.x), 0) / cs.length;
    let y = Math.max(...cs.map((c) => sy(c.y))) + rad * view.k + 15;
    const clash = () => taken.some((t) => Math.abs(t.x - x) < (t.w + w) / 2 + 6 && Math.abs(t.y - y) < 15) || marks.some((m) => Math.abs(m.x - x) < w / 2 + 8 && y - 12 < m.y + 9 && y + 3 > m.y - 9);
    for (let i = 0; i < 20 && clash(); i++) y += 15;
    taken.push({ x, y, w });
    ctx.lineWidth = 4; ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(12,11,9,.88)'; ctx.strokeText(text, x, y);
    ctx.fillStyle = a.color || COLORS[0]; ctx.fillText(text, x, y);
  }

  // presence
  disc(0, 0, s.pr, '#e9cf8a', { fill: 0.07, width: 2, label: `Your Presence · ${fmt(s.pr)} m` });
  if (r.minionPresence.on) for (const m of r.minions) disc(m.x, m.y, s.mpr, '#7fc4d6', { fill: 0.05, dash: [5, 5], width: 1.2 });

  // enemies
  for (const e of r.enemies) {
    const hit = s.areas.some(({ a, rad }) => centres(a).some((c) => (c === e ? a.anchor === 'enemies' : dist(e, c) <= rad)));
    const x = sx(e.x), y = sy(e.y), z = 8;
    ctx.beginPath(); ctx.moveTo(x, y - z); ctx.lineTo(x + z, y); ctx.lineTo(x, y + z); ctx.lineTo(x - z, y); ctx.closePath();
    ctx.fillStyle = hit ? '#f0705c' : '#3a1c18'; ctx.fill(); ctx.strokeStyle = hit ? '#ffd0c8' : '#a8483c'; ctx.lineWidth = 1.5; ctx.stroke();
  }
  // minions, with a tether showing in or out of presence
  r.minions.forEach((m, i) => {
    const inside = dist(m) <= s.pr, x = sx(m.x), y = sy(m.y);
    ctx.beginPath(); ctx.moveTo(sx(0), sy(0)); ctx.lineTo(x, y);
    ctx.strokeStyle = inside ? 'rgba(127,191,138,.5)' : 'rgba(217,80,63,.45)'; ctx.setLineDash(inside ? [] : [4, 5]); ctx.lineWidth = 1; ctx.stroke(); ctx.setLineDash([]);
    ctx.beginPath(); ctx.arc(x, y, 9, 0, Math.PI * 2);
    ctx.fillStyle = inside ? '#2f5a3a' : '#33221f'; ctx.fill(); ctx.strokeStyle = inside ? '#9fe0ab' : '#b3685c'; ctx.lineWidth = 2; ctx.stroke();
    ctx.font = '600 10px Inter, sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = inside ? '#d9f5de' : '#e0b0a8'; ctx.fillText(String(i + 1), x, y + 3.5);
    if (hover === m) { ctx.font = '11px Inter, sans-serif'; ctx.fillStyle = '#ddd4c4'; ctx.fillText(`${fmt(dist(m))} m · ${inside ? 'in presence' : 'out of presence'}`, x, y - 15); }
  });
  // target reticle
  if (r.areas.some((a) => a.anchor === 'target')) {
    const x = sx(r.target.x), y = sy(r.target.y);
    ctx.strokeStyle = '#f1e7d0'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x, y, 6, 0, Math.PI * 2);
    ctx.moveTo(x - 11, y); ctx.lineTo(x - 3, y); ctx.moveTo(x + 3, y); ctx.lineTo(x + 11, y); ctx.moveTo(x, y - 11); ctx.lineTo(x, y - 3); ctx.moveTo(x, y + 3); ctx.lineTo(x, y + 11); ctx.stroke();
    if (hover === r.target) { ctx.font = '11px Inter, sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#ddd4c4'; ctx.fillText(`target · ${fmt(dist(r.target))} m from you`, x, y - 16); }
  }
  // you
  ctx.beginPath(); ctx.arc(sx(0), sy(0), 10, 0, Math.PI * 2); ctx.fillStyle = '#c8a86a'; ctx.fill(); ctx.strokeStyle = '#fff3cf'; ctx.lineWidth = 2; ctx.stroke();
  ctx.font = '700 10px Inter, sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#1b1408'; ctx.fillText('YOU', sx(0), sy(0) + 3.5);

  readout(s);
}

function readout(s = stats()) {
  const r = R(), el = $('#range-readout');
  if (!el) return;
  const rows = [[`${s.inPresence} of ${r.minions.length}`, 'minions inside your Presence'], [`${s.enemiesInPresence} of ${r.enemies.length}`, 'enemies inside your Presence']];
  if (r.minionPresence.on) rows.push([`${s.youInMinionPresence} of ${r.minions.length}`, 'minions whose Presence reaches you'], [`${s.enemiesInMinionPresence} of ${r.enemies.length}`, 'enemies inside a minion\'s Presence']);
  for (const { a, enemies } of s.areas) rows.push([`${enemies} of ${r.enemies.length}`, `enemies inside ${a.name || 'area'}`]);
  el.replaceChildren(...rows.map(([n, t]) => h('div', { class: 'ro' }, h('b', {}, n), h('span', {}, t))));
  const pr = $('#range-pr'); if (pr) pr.textContent = `${fmt(s.pr)} m radius`;
  const mpr = $('#range-mpr'); if (mpr) mpr.textContent = r.minionPresence.on ? `${fmt(s.mpr)} m radius` : 'off';
  for (const { a, rad } of s.areas) { const o = panel.querySelector(`[data-rad="${a.id}"]`); if (o) o.textContent = `${fmt(rad)} m`; }
}

// ---------- side panel ----------
const changed = (rebuild) => { saveBoard(); if (rebuild) build(); schedule(); };
const num = (obj, key, { step = 0.1, min = 0, title = '', suffix = '' } = {}) =>
  h('label', { class: 'num', title }, h('input', { type: 'number', step, min, value: obj[key], oninput: (e) => { obj[key] = e.target.value === '' ? 0 : Number(e.target.value); changed(); } }), suffix ? h('span', {}, suffix) : null);

function scatter(list, n, cx, cy, spread) {
  for (let i = 0; i < n; i++) { const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * spread; list.push({ id: uid(), x: Math.round((cx + Math.cos(a) * d) * 10) / 10, y: Math.round((cy + Math.sin(a) * d) * 10) / 10 }); }
}

function build() {
  const r = R();
  panel.replaceChildren(
    h('section', {},
      h('h3', {}, 'Your Presence'),
      h('div', { class: 'rrow' }, h('span', {}, 'Base radius'), num(r.presence, 'base', { suffix: 'm', title: 'Base Presence radius in metres' })),
      h('div', { class: 'rrow' }, h('span', {}, 'Increased Presence area'), num(r.presence, 'inc', { step: 1, min: -99, suffix: '%' })),
      h('div', { class: 'rout', id: 'range-pr' })),
    h('section', {},
      h('h3', {}, 'Minions'),
      h('div', { class: 'rrow' }, h('span', {}, `${r.minions.length} on the field`),
        h('span', { class: 'btns' },
          h('button', { class: 'btn-mini', onclick: () => { r.minions.pop(); changed(true); } }, '−'),
          h('button', { class: 'btn-mini', onclick: () => { scatter(r.minions, 1, 0, 0, presenceR() * 1.3); changed(true); } }, '+'),
          h('button', { class: 'btn-mini', title: 'Stand them in a ring just inside your Presence', onclick: () => { const d = presenceR() * 0.8; r.minions.forEach((m, i) => { const a = (i / r.minions.length) * Math.PI * 2 - Math.PI / 2; m.x = Math.round(Math.cos(a) * d * 10) / 10; m.y = Math.round(Math.sin(a) * d * 10) / 10; }); changed(); } }, 'Ring'))),
      h('label', { class: 'rrow check' }, h('span', {}, 'Minions have their own Presence'), h('input', { type: 'checkbox', checked: r.minionPresence.on, onchange: (e) => { r.minionPresence.on = e.target.checked; changed(true); } })),
      r.minionPresence.on ? h('div', { class: 'rrow' }, h('span', {}, 'Base radius'), num(r.minionPresence, 'base', { suffix: 'm' })) : null,
      r.minionPresence.on ? h('div', { class: 'rrow' }, h('span', {}, 'Increased area'), num(r.minionPresence, 'inc', { step: 1, min: -99, suffix: '%' })) : null,
      r.minionPresence.on ? h('div', { class: 'rout', id: 'range-mpr' }) : null),
    h('section', {},
      h('h3', {}, 'Enemies'),
      h('div', { class: 'rrow' }, h('span', {}, `${r.enemies.length} on the field`),
        h('span', { class: 'btns' },
          h('button', { class: 'btn-mini', onclick: () => { r.enemies.pop(); changed(true); } }, '−'),
          h('button', { class: 'btn-mini', onclick: () => { scatter(r.enemies, 1, r.target.x, r.target.y, 2); changed(true); } }, '+'),
          h('button', { class: 'btn-mini', title: 'Drop a pack of eight around the target', onclick: () => { scatter(r.enemies, 8, r.target.x, r.target.y, 3); changed(true); } }, 'Pack'),
          h('button', { class: 'btn-mini', onclick: () => { r.enemies = []; changed(true); } }, 'Clear')))),
    h('section', {},
      h('h3', {}, 'Skill areas'),
      ...r.areas.map((a) => h('div', { class: 'area', style: { '--c': a.color || COLORS[0] } },
        h('div', { class: 'rrow' },
          h('input', { class: 'area-name', value: a.name, placeholder: 'Skill name', spellcheck: false, oninput: (e) => { a.name = e.target.value; changed(); } }),
          h('button', { class: 'card-x', title: 'Remove', onclick: () => { r.areas = r.areas.filter((x) => x !== a); changed(true); } }, '×')),
        h('div', { class: 'rrow' }, h('span', {}, 'Base radius'), num(a, 'radius', { suffix: 'm' })),
        h('div', { class: 'rrow' }, h('span', {}, 'Increased area'), num(a, 'inc', { step: 1, min: -99, suffix: '%' })),
        h('div', { class: 'rrow' }, h('span', {}, 'Centred'),
          h('select', { onchange: (e) => { a.anchor = e.target.value; changed(true); } }, Object.entries(ANCHORS).map(([v, t]) => h('option', { value: v, selected: a.anchor === v }, t)))),
        h('div', { class: 'rout', dataset: { rad: a.id } }))),
      h('button', { class: 'btn-mini', onclick: () => { r.areas.push({ id: uid(), name: '', radius: 2, inc: 0, anchor: 'target', color: COLORS[r.areas.length % COLORS.length] }); changed(true); } }, '+ Add an area')),
    h('section', {}, h('h3', {}, 'Reading'), h('div', { id: 'range-readout' })),
    h('p', { class: 'range-note' }, 'Distances are in metres (1 m = 10 game units). Increased area scales the area, so radius grows by its square root: +100% area is about 1.41× the radius. Base Presence is 4 m and is changed only by Presence Area modifiers, not Skill Area ones (poe2db, patch 0.5.5e). Type in your own tooltip numbers, since 1.0 may change them.'),
    h('button', { class: 'btn-mini', onclick: () => { state.board.range = DEFAULTS(); view.fitted = false; changed(true); } }, 'Reset the sandbox'));
  // screen readers hear what each field and button is for (the row's words and its section), not "m", "%" or "+"
  for (const sec of panel.querySelectorAll('section')) {
    const head = sec.querySelector('h3')?.textContent || '';
    for (const el of sec.querySelectorAll('input, select, button')) {
      if (el.getAttribute('aria-label')) continue;
      const row = el.closest('.rrow, label, div');
      const words = row?.querySelector(':scope > span')?.textContent?.trim() || el.closest('[data-rad]')?.dataset.rad || '';
      const glyph = el.tagName === 'BUTTON' ? el.textContent.trim() : '';
      const what = glyph === '−' ? `Remove one from ${head}` : glyph === '+' ? `Add one to ${head}` : glyph === '×' ? `Remove this ${head.toLowerCase().replace(/s$/, '')}` : glyph ? `${glyph} (${head})` : `${head}: ${words || (el.tagName === 'SELECT' ? 'centred on' : el.type === 'text' ? 'name' : 'value')}`;
      el.setAttribute('aria-label', what);
    }
  }
  readout();
}

// ---------- interaction ----------
function pick(cx, cy) {
  const r = R(), near = (p, px = 14) => Math.hypot(sx(p.x) - cx, sy(p.y) - cy) <= px;
  if (r.areas.some((a) => a.anchor === 'target') && near(r.target)) return r.target;
  return r.minions.find((m) => near(m)) || r.enemies.find((e) => near(e)) || null;
}

export function initRange() {
  let drag = null;
  const pinching = pinch(cv, { get: () => ({ ...view }), set: (v) => { if (drag?.item) { drag.item.x = drag.from.x; drag.item.y = drag.from.y; } drag = null; Object.assign(view, v); schedule(); }, min: 5, max: 160 });
  cv.addEventListener('pointerdown', (e) => {
    if (pinching()) return;
    const b = cv.getBoundingClientRect(), cx = e.clientX - b.left, cy = e.clientY - b.top, hit = pick(cx, cy);
    drag = hit ? { item: hit, from: { x: hit.x, y: hit.y } } : { pan: { x: e.clientX - view.x, y: e.clientY - view.y } };
    cv.setPointerCapture(e.pointerId);
  });
  cv.addEventListener('pointermove', (e) => {
    const b = cv.getBoundingClientRect(), cx = e.clientX - b.left, cy = e.clientY - b.top;
    if (drag?.item) { drag.item.x = Math.round(((cx - view.x) / view.k) * 10) / 10; drag.item.y = Math.round(((cy - view.y) / view.k) * 10) / 10; hover = drag.item; schedule(); return; }
    if (drag?.pan) { view.x = e.clientX - drag.pan.x; view.y = e.clientY - drag.pan.y; schedule(); return; }
    const hit = pick(cx, cy);
    if (hit !== hover) { hover = hit; cv.style.cursor = hit ? 'move' : 'grab'; schedule(); }
  });
  cv.addEventListener('pointerup', () => { if (drag?.item) saveBoard(); drag = null; });
  cv.addEventListener('pointercancel', () => { if (drag?.item) { drag.item.x = drag.from.x; drag.item.y = drag.from.y; schedule(); } drag = null; });
  cv.addEventListener('wheel', (e) => {
    e.preventDefault();
    // a trackpad's scroll (or shift+wheel) pans; a pinch or a mouse wheel's notches zoom
    {
      const line = e.deltaMode === 1, notch = line || (Math.abs(e.deltaY) >= 50 && Number.isInteger(e.deltaY) && !e.deltaX);
      if (!e.ctrlKey && (e.shiftKey || e.deltaX || !notch)) {
        const dx = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX, dy = e.shiftKey && !e.deltaX ? 0 : e.deltaY;
        view.x -= dx * (line ? 16 : 1); view.y -= dy * (line ? 16 : 1); draw(); return;
      }
    }
    const b = cv.getBoundingClientRect(), px = e.clientX - b.left, py = e.clientY - b.top;
    const k = clamp(view.k * Math.exp(-e.deltaY * 0.0015), 5, 160);
    view.x = px - ((px - view.x) / view.k) * k; view.y = py - ((py - view.y) / view.k) * k; view.k = k; schedule();
  }, { passive: false });
  on('view', (v) => { if (v === 'range') { build(); schedule(); } });
  on('board', () => { if (state.view === 'range') { build(); schedule(); } });
  window.addEventListener('resize', () => { if (state.view === 'range') schedule(); });
}
