// The Passive Tree view: draws an imported tree on a canvas, with search,
// click-to-allocate (shortest path) and per-tree allocations saved on the board.
import { state, api, saveBoard, on, h, $, esc, clamp, toast, pinch } from './core.js';

const cv = $('#tree-canvas'), ctx = cv.getContext('2d'), tip = $('#tree-tip');
const sel = $('#tree-select'), selClass = $('#tree-class'), selAsc = $('#tree-asc'), search = $('#tree-search');
const RADIUS = { small: 30, attribute: 26, notable: 50, keystone: 74, socket: 50, start: 90, ascStart: 60, mastery: 40 };
const cache = new Map();
const view = { x: 0, y: 0, k: 0.03 };
let needFit = false; // a fit asked for while the view was hidden waits until it shows
let tree = null, byId = new Map(), edges = [], alloc = new Set(), matches = null, hover = null, preview = [], raf = 0;

const conf = () => {
  if (!tree) return {};
  state.board.trees ||= {};
  return (state.board.trees[tree.id] ||= { cls: '', asc: '', allocated: [] });
};
const visible = (n) => !n.asc || n.asc === conf().asc;
const isStart = (n) => n.kind === 'start' && (n.starts || []).includes(conf().cls);
const roots = (ascName) => tree.nodes.filter((n) => (ascName ? n.kind === 'ascStart' && n.asc === ascName : isStart(n)));

function schedule() { if (!raf) raf = requestAnimationFrame(() => { raf = 0; draw(); }); }

function fit(nodes = tree?.nodes.filter(visible)) {
  if (!nodes?.length) return;
  const xs = nodes.map((n) => n.x), ys = nodes.map((n) => n.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const w = cv.clientWidth, ht = cv.clientHeight, pad = 60;
  if (!w || !ht) { needFit = true; return; }
  needFit = false;
  view.k = clamp(Math.min((w - pad * 2) / Math.max(maxX - minX, 600), (ht - pad * 2) / Math.max(maxY - minY, 600)), 0.008, 0.6);
  view.x = w / 2 - ((minX + maxX) / 2) * view.k;
  view.y = ht / 2 - ((minY + maxY) / 2) * view.k;
  schedule();
}

function draw() {
  const dpr = window.devicePixelRatio || 1, w = cv.clientWidth, ht = cv.clientHeight;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(ht * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(ht * dpr); }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, ht);
  if (!tree) return;
  ctx.setTransform(dpr * view.k, 0, 0, dpr * view.k, dpr * view.x, dpr * view.y);
  const px = 1 / view.k; // one screen pixel in tree units
  const inPreview = new Set(preview.map((n) => n.id));
  const on = (n) => alloc.has(n.id) || isStart(n) || (n.kind === 'ascStart' && n.asc === conf().asc);

  const stroke = (filter, style, width) => {
    ctx.beginPath();
    for (const [a, b] of edges) { if (!visible(a) || !visible(b) || !!a.asc !== !!b.asc || !filter(a, b)) continue; ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); }
    ctx.strokeStyle = style; ctx.lineWidth = width; ctx.stroke();
  };
  stroke((a, b) => !(on(a) && on(b)), 'rgba(122,104,74,.42)', Math.max(7, px));
  stroke((a, b) => (inPreview.has(a.id) || on(a)) && (inPreview.has(b.id) || on(b)) && (inPreview.has(a.id) || inPreview.has(b.id)), 'rgba(127,196,214,.85)', Math.max(12, 2 * px));
  stroke((a, b) => on(a) && on(b), '#e9cf8a', Math.max(14, 2.2 * px));

  for (const n of tree.nodes) {
    if (!visible(n)) continue;
    const lit = on(n), hit = matches?.has(n.id), big = n.kind === 'keystone' || n.kind === 'notable';
    let r = Math.max(RADIUS[n.kind] || 30, (big ? 2.4 : 1.3) * px);
    if (hit) r = Math.max(r, 4.5 * px);
    ctx.globalAlpha = matches && !hit && !lit ? 0.28 : 1;
    ctx.beginPath(); ctx.arc(n.x, n.y, r, 0, Math.PI * 2);
    ctx.fillStyle = lit ? '#f0d68f' : inPreview.has(n.id) ? '#7fc4d6' : n.kind === 'keystone' ? '#5d3d2c' : n.kind === 'notable' ? '#4a3d28' : n.kind === 'socket' ? '#27424a' : '#2a241c';
    ctx.fill();
    ctx.lineWidth = Math.max(big ? 9 : 5, px * (big ? 1.2 : 0.7));
    ctx.strokeStyle = hit ? '#7fe3ff' : lit ? '#fff3cf' : n.kind === 'keystone' ? '#c98a52' : big ? '#b89a5e' : n.kind === 'socket' ? '#5fa3b3' : '#6d5d42';
    ctx.stroke();
    if (hit) { ctx.beginPath(); ctx.arc(n.x, n.y, r + 5 * px, 0, Math.PI * 2); ctx.strokeStyle = 'rgba(127,227,255,.35)'; ctx.lineWidth = 3 * px; ctx.stroke(); }
  }
  ctx.globalAlpha = 1;

  // names once you are close enough to read them
  if (view.k > 0.11) {
    ctx.font = `600 ${Math.max(40, 11 * px)}px "Cormorant SC", Georgia, serif`; ctx.textAlign = 'center'; ctx.fillStyle = '#d9cdb4';
    const x0 = -view.x / view.k, y0 = -view.y / view.k, x1 = x0 + w / view.k, y1 = y0 + ht / view.k;
    for (const n of tree.nodes) {
      if (!visible(n) || (n.kind !== 'notable' && n.kind !== 'keystone') || n.x < x0 || n.x > x1 || n.y < y0 || n.y > y1) continue;
      ctx.fillText(n.name, n.x, n.y + (RADIUS[n.kind] || 30) + 16 * px);
    }
  }
}

function nodeAt(cx, cy) {
  const x = (cx - view.x) / view.k, y = (cy - view.y) / view.k, slack = 7 / view.k;
  let best = null, bd = Infinity;
  for (const n of tree.nodes) {
    if (!visible(n)) continue;
    const d = Math.hypot(n.x - x, n.y - y);
    if (d < Math.max(RADIUS[n.kind] || 30, slack) + slack * 0.4 && d < bd) { bd = d; best = n; }
  }
  return best;
}

// Shortest route from what is already taken (or the class start) to the target.
function pathTo(target) {
  const ok = (n) => (target.asc ? n.asc === target.asc : !n.asc && (n.kind !== 'start' || isStart(n)));
  const goal = new Set(roots(target.asc).map((n) => n.id));
  for (const id of alloc) { const n = byId.get(id); if (n && ok(n)) goal.add(id); }
  if (!goal.size) return null;
  if (goal.has(target.id)) return [];
  const prev = new Map([[target.id, null]]), queue = [target];
  while (queue.length) {
    const n = queue.shift();
    for (const id of n.adj) {
      const m = byId.get(id);
      if (!m || prev.has(id) || !ok(m)) continue;
      prev.set(id, n.id);
      if (goal.has(id)) { const out = []; for (let c = n.id; c; c = prev.get(c)) out.push(byId.get(c)); return out; }
      queue.push(m);
    }
  }
  return null;
}

function prune() { // drop anything no longer connected to a start
  const keep = new Set();
  for (const ascName of ['', conf().asc].filter((v, i) => i === 0 || v)) {
    const queue = roots(ascName).slice();
    const seen = new Set(queue.map((n) => n.id));
    while (queue.length) {
      const n = queue.shift();
      for (const id of n.adj) { if (seen.has(id) || !alloc.has(id)) continue; const m = byId.get(id); if (!!m.asc !== !!ascName) continue; seen.add(id); keep.add(id); queue.push(m); }
    }
  }
  alloc = keep;
}

function commit() {
  conf().allocated = [...alloc];
  saveBoard(); info(); schedule();
}

function info() {
  if (!tree) { $('#tree-info').textContent = ''; return; }
  const picked = [...alloc].map((id) => byId.get(id)).filter(Boolean);
  const main = picked.filter((n) => !n.asc).length, asc = picked.length - main;
  const m = matches ? ` · ${matches.size} match${matches.size === 1 ? '' : 'es'}` : '';
  $('#tree-info').textContent = `${main} point${main === 1 ? '' : 's'}${asc ? ` + ${asc} ascendancy` : ''}${m}`;
}

function showTip(n, cx, cy) {
  if (!n) { tip.hidden = true; return; }
  const kind = { keystone: 'Keystone', notable: 'Notable', socket: 'Jewel socket', start: 'Class start', ascStart: 'Ascendancy', attribute: 'Attribute', small: 'Passive', mastery: 'Mastery' }[n.kind] || 'Passive';
  const color = n.kind === 'keystone' ? '#d98a45' : n.kind === 'notable' ? '#e9d7a5' : n.asc ? '#a884d8' : '#c8a86a';
  const cost = preview.length ? `<div class="tip-sep"></div><div class="tip-cost">${alloc.has(n.id) ? 'Click to refund' : `Click to take · ${preview.length} point${preview.length === 1 ? '' : 's'}`}</div>` : alloc.has(n.id) ? '<div class="tip-sep"></div><div class="tip-cost">Click to refund</div>' : '';
  tip.style.setProperty('--c', color);
  tip.innerHTML = `<div class="tip-head"><div class="tip-name">${esc(n.name || kind)}</div><div class="tip-kind">${kind}${n.asc ? ` · ${esc(n.asc)}` : ''}</div></div>` +
    (n.stats.length ? `<div class="tip-sep"></div>${n.stats.map((s) => `<div class="tip-line">${esc(s)}</div>`).join('')}` : '') +
    (n.options?.length ? `<div class="tip-sep"></div>${n.options.map((o) => `<div class="tip-line dim">${esc(o.name)}: ${esc(o.stats.join(', '))}</div>`).join('')}` : '') +
    (n.flavour ? `<div class="tip-sep"></div><div class="tip-flavour">${esc(String(n.flavour).replace(/\\n/g, '\n'))}</div>` : '') + cost;
  tip.hidden = false;
  const wrap = cv.getBoundingClientRect(), tw = tip.offsetWidth, th = tip.offsetHeight;
  tip.style.left = `${clamp(cx + 18, 8, wrap.width - tw - 8)}px`;
  tip.style.top = `${clamp(cy + 18, 8, wrap.height - th - 8)}px`;
}

function runSearch() {
  const q = search.value.trim().toLowerCase();
  matches = q.length < 2 ? null : new Set(tree.nodes.filter((n) => visible(n) && (n.name.toLowerCase().includes(q) || n.stats.some((s) => s.toLowerCase().includes(q)))).map((n) => n.id));
  info(); schedule();
}

function fillSelectors() {
  const c = conf();
  const names = [...new Set([...tree.classes.map((k) => k.name), ...tree.nodes.flatMap((n) => n.starts || [])])];
  selClass.replaceChildren(h('option', { value: '' }, 'Class…'), ...names.map((n) => h('option', { value: n, selected: n === c.cls }, n)));
  const ascs = tree.classes.find((k) => k.name === c.cls)?.ascendancies || [];
  selAsc.replaceChildren(h('option', { value: '' }, ascs.length ? 'Ascendancy…' : 'No ascendancy'), ...ascs.map((a) => h('option', { value: a, selected: a === c.asc }, a)));
  selAsc.disabled = !ascs.length;
}

async function load(id) {
  if (!id) { tree = null; $('#tree-empty').hidden = false; schedule(); info(); return; }
  try {
    if (!cache.has(id)) cache.set(id, await api(`/api/trees/${id}`));
    tree = cache.get(id);
  } catch (e) { toast(`Could not load that tree: ${e.message}`, 'bad'); return; }
  $('#tree-empty').hidden = true;
  byId = new Map(tree.nodes.map((n) => [n.id, n]));
  edges = [];
  for (const n of tree.nodes) for (const o of n.adj) if (n.id < o && byId.has(o)) edges.push([n, byId.get(o)]);
  alloc = new Set((conf().allocated || []).map(String).filter((x) => byId.has(x)));
  state.board.activeTree = id;
  fillSelectors(); runSearch(); info();
  requestAnimationFrame(() => fit());
}

async function refreshList(pick) {
  const { trees } = await api('/api/trees');
  state.trees = trees;
  const want = pick || (trees.some((t) => t.id === sel.value) ? sel.value : trees.some((t) => t.id === state.board.activeTree) ? state.board.activeTree : trees[trees.length - 1]?.id);
  sel.replaceChildren(...trees.map((t) => h('option', { value: t.id, selected: t.id === want }, `${t.era === 'one' ? '1.0' : 'Today'} · ${t.label}`)));
  sel.hidden = !trees.length;
  $('#tree-delete').hidden = !trees.length;
  if (want !== tree?.id || pick) { cache.delete(want); await load(want); }
  if (!trees.length) await load(null);
}

// ---------- import dialog ----------
function initImport() {
  const dlg = $('#dlg-import'), msg = $('#imp-msg');
  const open = async () => {
    msg.textContent = ''; msg.className = 'dlg-msg';
    dlg.showModal();
    try {
      const { versions } = await api('/api/trees/pob-versions');
      $('#imp-pob').replaceChildren(h('option', { value: '' }, 'Choose a version…'), ...versions.map((v) => h('option', { value: v }, v.replace('_', '.'))));
    } catch { $('#imp-pob').replaceChildren(h('option', { value: '' }, 'Could not reach GitHub')); }
  };
  $('#tree-import').onclick = open; $('#tree-import-2').onclick = open;
  $('#imp-cancel').onclick = () => dlg.close();
  $('#import-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const file = $('#imp-file').files[0], url = $('#imp-url').value.trim(), version = $('#imp-pob').value;
    const body = { label: $('#imp-label').value.trim(), era: $('#imp-era').value };
    if (file) Object.assign(body, { source: 'text', text: await file.text(), filename: file.name });
    else if (url) Object.assign(body, { source: 'url', url });
    else if (version) Object.assign(body, { source: 'pob', version });
    else { msg.textContent = 'Choose a version, paste a URL, or pick a file.'; msg.className = 'dlg-msg bad'; return; }
    msg.textContent = 'Importing…'; msg.className = 'dlg-msg';
    try {
      const r = await api('/api/trees/import', { method: 'POST', body });
      dlg.close();
      toast(`Imported ${r.counts.nodes} nodes (${r.counts.notables} notables, ${r.counts.keystones} keystones).`, 'good');
      await refreshList(r.id);
    } catch (err) { msg.textContent = `${err.message} If a site hides its data, ask Claude in Counsel to fetch the tree for you.`; msg.className = 'dlg-msg bad'; }
  });
}

export function initTree() {
  let drag = null, armed = null;
  pinch(cv, { get: () => ({ ...view }), set: (v) => { drag = null; Object.assign(view, v); tip.hidden = true; schedule(); }, min: 0.006, max: 1.2 });
  cv.addEventListener('pointerdown', (e) => { drag = { x: e.clientX - view.x, y: e.clientY - view.y, sx: e.clientX, sy: e.clientY, moved: false }; cv.setPointerCapture(e.pointerId); });
  cv.addEventListener('pointermove', (e) => {
    const r = cv.getBoundingClientRect(), cx = e.clientX - r.left, cy = e.clientY - r.top;
    if (drag) {
      if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 4) drag.moved = true;
      if (drag.moved) { view.x = e.clientX - drag.x; view.y = e.clientY - drag.y; tip.hidden = true; schedule(); return; }
    }
    if (!tree) return;
    const n = nodeAt(cx, cy);
    if (n !== hover) {
      hover = n;
      preview = n && !alloc.has(n.id) && conf().cls ? pathTo(n) || [] : [];
      cv.style.cursor = n ? 'pointer' : 'grab';
      schedule();
    }
    showTip(n, cx, cy);
  });
  cv.addEventListener('pointerup', (e) => {
    const wasClick = drag && !drag.moved; drag = null;
    const touch = e.pointerType !== 'mouse';
    if (wasClick && tree && touch) {
      const r = cv.getBoundingClientRect(); hover = nodeAt(e.clientX - r.left, e.clientY - r.top);
      if (hover) showTip(hover, e.clientX - r.left, e.clientY - r.top);
      preview = hover && !alloc.has(hover.id) && conf().cls ? pathTo(hover) || [] : [];
      schedule();
      // a first tap on a node that costs more than one point only shows the path
      if (hover && preview.length > 2 && armed !== hover.id) { armed = hover.id; toast(`Tap again to take this path (${preview.filter((p) => p.kind !== 'start' && p.kind !== 'ascStart').length} points).`); return; }
    }
    armed = null;
    if (!wasClick || !tree || !hover) return;
    const n = hover;
    if (n.kind === 'start' || n.kind === 'ascStart') return;
    if (!conf().cls) return toast('Pick a class first, so there is somewhere to path from.');
    if (n.asc && !conf().asc) return toast('Pick an ascendancy first.');
    if (alloc.has(n.id)) { alloc.delete(n.id); prune(); }
    else {
      const path = pathTo(n);
      if (!path) return toast('No route to that node from your class start.', 'bad');
      path.forEach((p) => { if (p.kind !== 'start' && p.kind !== 'ascStart') alloc.add(p.id); });
    }
    preview = []; hover = null; tip.hidden = true; commit();
  });
  cv.addEventListener('pointerleave', (e) => { if (e.pointerType !== 'mouse') return; hover = null; preview = []; tip.hidden = true; schedule(); });
  cv.addEventListener('wheel', (e) => {
    e.preventDefault();
    // a trackpad's scroll (or shift+wheel) pans; a pinch or a mouse wheel's notches zoom
    {
      const line = e.deltaMode === 1, notch = line || (Math.abs(e.deltaY) >= 50 && Number.isInteger(e.deltaY) && !e.deltaX);
      if (!e.ctrlKey && (e.shiftKey || e.deltaX || !notch)) {
        const dx = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX, dy = e.shiftKey && !e.deltaX ? 0 : e.deltaY;
        view.x -= dx * (line ? 16 : 1); view.y -= dy * (line ? 16 : 1); schedule(); return;
      }
    }
    const r = cv.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
    const k = clamp(view.k * Math.exp(-e.deltaY * 0.0016), 0.006, 1.2);
    view.x = px - ((px - view.x) / view.k) * k; view.y = py - ((py - view.y) / view.k) * k; view.k = k;
    schedule();
  }, { passive: false });

  sel.onchange = () => { load(sel.value); saveBoard(); };
  selClass.onchange = () => { const c = conf(); c.cls = selClass.value; c.asc = ''; alloc = new Set(); fillSelectors(); commit(); fit(); };
  selAsc.onchange = () => { conf().asc = selAsc.value; prune(); commit(); fit(); };
  search.addEventListener('input', runSearch);
  search.addEventListener('keydown', (e) => { if (e.key === 'Enter' && matches?.size) fit([...matches].map((id) => byId.get(id))); });
  $('#tree-fit').onclick = () => fit();
  $('#tree-reset').onclick = () => { alloc = new Set(); commit(); };
  $('#tree-delete').onclick = async () => {
    if (!tree || !confirm(`Remove the imported tree "${tree.label}"? Points allocated on it are kept on the board in case you import it again.`)) return;
    await api(`/api/trees/${tree.id}`, { method: 'DELETE' });
    cache.delete(tree.id); tree = null;
    await refreshList();
  };
  initImport();

  on('view', (v) => { if (v === 'tree') { requestAnimationFrame(() => { if (tree && (needFit || view.k === 0.03)) fit(); else schedule(); }); } });
  on('tree-search', (q) => { search.value = q; if (!tree) return; runSearch(); requestAnimationFrame(() => { if (matches?.size) fit([...matches].map((id) => byId.get(id))); }); });
  on('trees-changed', () => refreshList().catch(() => {}));
  on('board', () => { if (tree) { alloc = new Set((conf().allocated || []).map(String).filter((x) => byId.has(x))); fillSelectors(); info(); schedule(); } });
  window.addEventListener('resize', schedule);
  return refreshList().catch((e) => toast(e.message, 'bad'));
}
