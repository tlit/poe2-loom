// The Flow view: draws the analysis as a left-to-right chart of gems, gear and
// passives feeding mechanics and payoffs, with item-tooltip style details.
import { state, api, on, emit, h, $, $$, esc, clamp, setView, toast } from './core.js';
import { codexIn } from './codex.js';

const W = 236, H = 78, GX = 132, GY = 26;
const TYPES = {
  skill: { label: 'Skill', color: '#3fb8ae' },
  support: { label: 'Support', color: '#7f9bd1' },
  gear: { label: 'Gear', color: '#d98a45' },
  passive: { label: 'Passive', color: '#c8a86a' },
  ascendancy: { label: 'Ascendancy', color: '#e9d7a5' },
  mechanic: { label: 'Mechanic', color: '#a884d8' },
  resource: { label: 'Resource', color: '#c7566a' },
  defence: { label: 'Defence', color: '#8fae7c' },
  payoff: { label: 'Payoff', color: '#f2d26b' },
  gap: { label: 'Gap', color: '#d9503f' },
};
const EDGES = {
  enables: { color: '#c8a86a', label: 'enables' },
  scales: { color: '#e8dcc0', label: 'scales' },
  triggers: { color: '#6fb6e8', label: 'triggers' },
  converts: { color: '#a884d8', label: 'converts' },
  sustains: { color: '#7fbf8a', label: 'sustains' },
  requires: { color: '#8b8172', label: 'requires', dash: '2 5' },
  conflicts: { color: '#d9503f', label: 'conflicts', dash: '7 5' },
};
const ERA = { pre: 'Today', one: '1.0', both: 'Both' };
const TYPE_ORDER = ['gear', 'passive', 'ascendancy', 'support', 'skill', 'resource', 'mechanic', 'defence', 'gap', 'payoff'];

const icon = (type) => {
  const p = {
    skill: '<path d="M20 4 34 12v16L20 36 6 28V12Z"/><path d="M20 4v32M6 12l28 16M34 12 6 28" opacity=".45"/>',
    support: '<circle cx="20" cy="20" r="13"/><circle cx="20" cy="20" r="6.5" opacity=".6"/>',
    gear: '<rect x="7" y="7" width="26" height="26" rx="3"/><path d="M20 11 29 20 20 29 11 20Z" opacity=".6"/>',
    passive: '<circle cx="20" cy="20" r="14"/><circle cx="20" cy="20" r="9.5" opacity=".5"/><circle cx="20" cy="20" r="2.6" fill="currentColor"/>',
    ascendancy: '<path d="M13 4h14l9 9v14l-9 9H13l-9-9V13Z"/><path d="M20 10l3 7h7l-5.5 4.5 2 7.5-6.500-4.500-6.500 4.500 2-7.500L10 17h7Z" opacity=".65"/>',
    mechanic: '<path d="M20 3 37 20 20 37 3 20Z"/><path d="M20 11 29 20 20 29 11 20Z" opacity=".55"/>',
    resource: '<path d="M16 5h8v7l7 9a11 11 0 1 1-22 0l7-9Z"/><path d="M11 24h18" opacity=".5"/>',
    defence: '<path d="M20 4 33 9v10c0 9-6 14-13 17C13 33 7 28 7 19V9Z"/><path d="M20 10v20" opacity=".5"/>',
    payoff: '<path d="M20 2l4.500 11.500L36 9l-4.500 11L36 31l-11.500-4.500L20 38l-4.500-11.500L4 31l4.500-11L4 9l11.500 4.500Z"/><circle cx="20" cy="20" r="3" fill="currentColor"/>',
    gap: '<circle cx="20" cy="20" r="14" stroke-dasharray="4 4"/><path d="M15.500 16a4.500 4.500 0 1 1 6.500 4c-1.500.8-2 1.700-2 3.500M20 28.500v.5" stroke-linecap="round"/>',
  }[type] || '<circle cx="20" cy="20" r="13"/>';
  return `<svg viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round">${p}</svg>`;
};

const canvas = $('#flow-canvas'), world = $('#flow-world'), nodesEl = $('#flow-nodes'), edgesEl = $('#flow-edges'), side = $('#flow-side');
const view = { x: 40, y: 40, k: 1 };
let graph = null, selected = null, era = 'all';
// 'lr' = left to right, 'tb' = top to bottom (sources at the top, payoffs at the bottom)
let dir = localStorage.getItem('loom.flow.dir') === 'tb' ? 'tb' : 'lr';

// ---------- layout ----------
function layout(an, vertical = false) {
  const nodes = (an.nodes || []).filter((n) => n && n.id).map((n) => ({ ...n, type: TYPES[n.type] ? n.type : 'mechanic' }));
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const seen = new Set();
  const edges = (an.edges || []).filter((e) => {
    const key = `${e.from}>${e.to}`;
    if (!byId.has(e.from) || !byId.has(e.to) || e.from === e.to || seen.has(key)) return false;
    seen.add(key); return true;
  }).map((e) => ({ ...e, kind: EDGES[e.kind] ? e.kind : 'enables' }));

  // layering ignores "conflicts" (they are tensions, not flow) and breaks cycles
  const flow = edges.filter((e) => e.kind !== 'conflicts');
  const outs = new Map(nodes.map((n) => [n.id, []]));
  const indeg = new Map(nodes.map((n) => [n.id, 0]));
  flow.forEach((e) => { outs.get(e.from).push(e.to); indeg.set(e.to, indeg.get(e.to) + 1); });
  const dag = [], mark = new Map();
  const visit = (id) => {
    mark.set(id, 1);
    for (const to of outs.get(id)) {
      if (mark.get(to) === 1) dag.push([to, id]);
      else { dag.push([id, to]); if (!mark.get(to)) visit(to); }
    }
    mark.set(id, 2);
  };
  [...nodes].sort((a, b) => indeg.get(a.id) - indeg.get(b.id)).forEach((n) => { if (!mark.get(n.id)) visit(n.id); });

  const succ = new Map(nodes.map((n) => [n.id, []])), pred = new Map(nodes.map((n) => [n.id, []]));
  dag.forEach(([a, b]) => { succ.get(a).push(b); pred.get(b).push(a); });
  const layer = new Map();
  const depth = (id) => {
    if (layer.has(id)) return layer.get(id);
    layer.set(id, 0);
    const d = pred.get(id).length ? Math.max(...pred.get(id).map(depth)) + 1 : 0;
    layer.set(id, d); return d;
  };
  nodes.forEach((n) => depth(n.id));
  // pull sources up against what they feed, and push payoffs to the far right
  const maxL = Math.max(0, ...layer.values());
  nodes.forEach((n) => { if (n.type === 'payoff' && !succ.get(n.id).length) layer.set(n.id, maxL); });
  nodes.forEach((n) => { if (!pred.get(n.id).length && succ.get(n.id).length) layer.set(n.id, Math.min(...succ.get(n.id).map((s) => layer.get(s))) - 1); });

  const layers = [];
  nodes.forEach((n) => { const l = layer.get(n.id); (layers[l] ||= []).push(n); });
  for (let i = 0; i < layers.length; i++) layers[i] ||= [];
  layers.forEach((L) => L.sort((a, b) => TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type) || a.label.localeCompare(b.label)));

  const neigh = new Map(nodes.map((n) => [n.id, [...pred.get(n.id), ...succ.get(n.id)]]));
  const pos = new Map();
  const index = () => layers.forEach((L) => L.forEach((n, i) => pos.set(n.id, (i + 0.5) / L.length)));
  index();
  for (let it = 0; it < 8; it++) {
    const order = it % 2 ? [...layers].reverse() : layers;
    for (const L of order) {
      const bary = new Map(L.map((n) => { const ns = neigh.get(n.id); return [n.id, ns.length ? ns.reduce((s, m) => s + pos.get(m), 0) / ns.length : pos.get(n.id)]; }));
      L.sort((a, b) => bary.get(a.id) - bary.get(b.id));
      L.forEach((n, i) => pos.set(n.id, (i + 0.5) / L.length));
    }
  }

  // coordinates: stack each layer, then pull nodes towards their neighbours.
  // Each pass re-sorts the layer by where its nodes want to be, so order and position never fight.
  // p runs along the flow (one step per layer), c across it. Left to right: p = x, c = y. Top down: swapped.
  const CROSS = vertical ? W : H, CGAP = vertical ? 30 : GY, PSTEP = vertical ? H + 92 : W + GX;
  const STEP = CROSS + CGAP;
  layers.forEach((L, li) => L.forEach((n, i) => { n.p = li * PSTEP; n.c = (i - (L.length - 1) / 2) * STEP; }));
  for (let it = 0; it < 12; it++) {
    for (const L of it % 2 ? [...layers].reverse() : layers) {
      const want = new Map(L.map((n) => { const ns = neigh.get(n.id); return [n.id, ns.length ? ns.reduce((s, m) => s + byId.get(m).c, 0) / ns.length : n.c]; }));
      L.sort((a, b) => want.get(a.id) - want.get(b.id));
      // place in order with minimum spacing, then slide the whole run back so the average error is zero
      const placed = [];
      L.forEach((n, i) => { placed[i] = i ? Math.max(want.get(n.id), placed[i - 1] + STEP) : want.get(n.id); });
      for (let i = L.length - 2; i >= 0; i--) { // let earlier nodes ride up towards crowded later ones
        const slack = placed[i + 1] - STEP - placed[i];
        const err = placed[i + 1] - want.get(L[i + 1].id);
        if (err > 0 && slack >= 0) placed[i] -= Math.min(err / 2, Math.max(0, placed[i] - (i ? placed[i - 1] + STEP : -Infinity)));
      }
      const shift = placed.reduce((s, v, i) => s + (v - want.get(L[i].id)), 0) / (L.length || 1);
      L.forEach((n, i) => { n.c = placed[i] - shift; });
    }
  }
  // pack separate sub-graphs together so unrelated chains do not drift apart
  const comp = new Map();
  nodes.forEach((n) => { if (comp.has(n.id)) return; const stack = [n.id]; comp.set(n.id, n.id); while (stack.length) { const c = stack.pop(); for (const m of neigh.get(c)) if (!comp.has(m)) { comp.set(m, n.id); stack.push(m); } } });
  const groups = [...new Set(comp.values())].map((id) => nodes.filter((n) => comp.get(n.id) === id)).sort((a, b) => b.length - a.length);
  let cursor = 0;
  for (const g of groups) {
    const top = Math.min(...g.map((n) => n.c)), bottom = Math.max(...g.map((n) => n.c)) + CROSS;
    g.forEach((n) => { n.c += cursor - top; });
    cursor += bottom - top + CGAP * 2.2;
  }
  nodes.forEach((n) => { if (vertical) { n.x = n.c; n.y = n.p; } else { n.x = n.p; n.y = n.c; } });
  const minX = Math.min(...nodes.map((n) => n.x)), minY = Math.min(...nodes.map((n) => n.y));
  nodes.forEach((n) => { n.x -= minX; n.y -= minY; });
  const bounds = { w: Math.max(...nodes.map((n) => n.x)) + W, h: Math.max(...nodes.map((n) => n.y)) + H };
  return { nodes, edges, byId, bounds, vertical };
}

function edgeGeometry(a, b) {
  return graph?.vertical ? edgeDown(a, b) : edgeAcross(a, b);
}

const mid = (x1, y1, c1, c2, x2, y2) => {
  const t = 0.5, u = 1 - t;
  return {
    d: `M${x1} ${y1} C${c1[0]} ${c1[1]}, ${c2[0]} ${c2[1]}, ${x2} ${y2}`,
    mx: u * u * u * x1 + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * x2,
    my: u * u * u * y1 + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * y2,
  };
};

// top down: leave from the bottom edge, arrive on the top edge
function edgeDown(a, b) {
  let x1 = a.x + W / 2, y1 = a.y + H, x2 = b.x + W / 2, y2 = b.y, c1, c2;
  if (b.y > a.y) {
    const dy = Math.max(40, (y2 - y1) * 0.5);
    c1 = [x1, y1 + dy]; c2 = [x2, y2 - dy];
  } else if (b.y === a.y) { // same row: loop out below
    y2 = b.y + H;
    const bulge = 44 + Math.abs(x2 - x1) * 0.12;
    c1 = [x1, y1 + bulge]; c2 = [x2, y2 + bulge];
  } else { // backwards
    const dy = 80;
    c1 = [x1 + (x2 > x1 ? 90 : -90), y1 + dy]; c2 = [x2 + (x2 > x1 ? -90 : 90), y2 - dy];
  }
  return mid(x1, y1, c1, c2, x2, y2);
}

function edgeAcross(a, b) {
  let x1 = a.x + W, y1 = a.y + H / 2, x2 = b.x, y2 = b.y + H / 2, c1, c2;
  if (b.x > a.x) {
    const dx = Math.max(50, (x2 - x1) * 0.5);
    c1 = [x1 + dx, y1]; c2 = [x2 - dx, y2];
  } else if (b.x === a.x) { // same column: loop out to the right
    x2 = b.x + W;
    const bulge = 54 + Math.abs(y2 - y1) * 0.12;
    c1 = [x1 + bulge, y1]; c2 = [x2 + bulge, y2];
  } else { // backwards
    const dx = 90;
    c1 = [x1 + dx, y1 + (y2 > y1 ? 70 : -70)]; c2 = [x2 - dx, y2 + (y2 > y1 ? -70 : 70)];
  }
  return mid(x1, y1, c1, c2, x2, y2);
}

// ---------- rendering ----------
const eraMatch = (n) => era === 'all' || n.era === 'both' || n.era === era || !n.era;

function applyView() { world.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.k})`; }

function fit() {
  if (!graph) return;
  const r = canvas.getBoundingClientRect();
  if (!r.width) return;
  const pad = 60;
  // top down, fit the width and let the chart scroll downwards rather than shrinking it to nothing
  view.k = graph.vertical
    ? clamp(Math.min((r.width - pad * 2) / graph.bounds.w, Math.max((r.height - pad * 2) / graph.bounds.h, 0.55)), 0.25, 1.15)
    : clamp(Math.min((r.width - pad * 2) / graph.bounds.w, (r.height - pad * 2) / graph.bounds.h), 0.25, 1.15);
  view.x = (r.width - graph.bounds.w * view.k) / 2;
  view.y = (r.height - graph.bounds.h * view.k) / 2;
  if (graph.vertical && graph.bounds.h * view.k > r.height - pad * 2) view.y = pad;
  applyView();
}

function paintDir() {
  const b = $('#flow-orient');
  if (!b) return;
  b.classList.toggle('on', dir === 'tb');
  b.title = dir === 'tb' ? 'Chart runs top to bottom. Click for left to right.' : 'Chart runs left to right. Click for top to bottom.';
  $('#flow-orient-label').textContent = dir === 'tb' ? 'Top down' : 'Left to right';
}

// The description itself lives in the Reading strip above every view (reading.js).
function render() {
  const an = state.analysis;
  $('#view-flow').classList.toggle('empty', !an);
  if (!an || !an.nodes?.length) {
    graph = null; nodesEl.replaceChildren(); edgesEl.innerHTML = '';
    $('#flow-title').textContent = an ? 'The analysis has no nodes yet' : 'No reading yet';
    renderSide(); return;
  }
  graph = layout(an, dir === 'tb');
  paintDir();
  $('#flow-title').textContent = an.title || 'Build reading';

  const defs = Object.entries(EDGES).map(([k, v]) => `<marker id="arr-${k}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M1 1.500 9 5 1 8.500Z" fill="${v.color}"/></marker>`).join('');
  let svg = `<defs>${defs}</defs>`;
  for (const e of graph.edges) {
    const a = graph.byId.get(e.from), b = graph.byId.get(e.to), g = edgeGeometry(a, b), st = EDGES[e.kind];
    const label = e.label ? `<g class="edge-label" transform="translate(${g.mx} ${g.my})"><rect x="${-(e.label.length * 3.3 + 9)}" y="-10" width="${e.label.length * 6.6 + 18}" height="20" rx="10"/><text text-anchor="middle" dy="4" fill="${st.color}">${esc(e.label)}</text></g>` : '';
    svg += `<g class="edge" data-from="${esc(e.from)}" data-to="${esc(e.to)}"><path class="edge-glow" d="${g.d}" stroke="${st.color}"/><path class="edge-line" d="${g.d}" stroke="${st.color}" ${st.dash ? `stroke-dasharray="${st.dash}"` : ''} marker-end="url(#arr-${e.kind})"/>${label}</g>`;
  }
  edgesEl.innerHTML = svg;

  nodesEl.replaceChildren(...graph.nodes.map((n) => {
    const t = TYPES[n.type];
    const el = h('button', {
      class: `fnode type-${n.type} conf-${n.confidence || 'solid'}`, dataset: { id: n.id },
      style: { left: `${n.x}px`, top: `${n.y}px`, width: `${W}px`, height: `${H}px`, '--c': t.color },
      onclick: (ev) => { ev.stopPropagation(); selected = selected === n.id ? null : n.id; paint(); renderSide(); },
      onmouseenter: () => paint(n.id), onmouseleave: () => paint(),
    },
      h('span', { class: 'fnode-icon', html: icon(n.type) }),
      h('span', { class: 'fnode-body' },
        h('span', { class: 'fnode-type' }, t.label, n.confidence === 'speculative' ? ' · unproven' : ''),
        h('span', { class: 'fnode-label' }, n.label || n.id),
        h('span', { class: 'fnode-sum' }, n.summary || '')),
      n.era ? h('span', { class: `fnode-era era-${n.era}` }, ERA[n.era] || n.era) : null);
    el.style.setProperty('--c', t.color);
    return el;
  }));

  $('#flow-legend').innerHTML =
    Object.entries(EDGES).filter(([k]) => graph.edges.some((e) => e.kind === k)).map(([, v]) => `<span><i style="background:${v.color}"></i>${v.label}</span>`).join('') || '';
  paint(); paintArt(); renderSide();
  requestAnimationFrame(fit);
}

// Game art from the Codex: a node named after a skill, support or unique shows its icon instead of the
// generic type glyph. A node that names several (e.g. "Burgeon II, Momentum") shows the first large and
// up to three more as small pips.
const withArt = (n) => codexIn(n.label).filter((e) => e.icon);
function paintArt() {
  if (!graph) return;
  $$('.fnode', nodesEl).forEach((el) => {
    const n = graph.byId.get(el.dataset.id);
    const slot = $('.fnode-icon', el);
    const art = n && n.type !== 'gap' ? withArt(n) : [];
    const key = art.map((e) => e.slug).join('|');
    el.classList.toggle('has-art', art.length > 0);
    if ((slot.dataset.art || '') === key) return;
    slot.dataset.art = key;
    slot.innerHTML = !art.length ? icon(n.type)
      : `<img class="fnode-art kind-${art[0].kind}" src="${esc(art[0].icon)}" alt="" draggable="false">` +
        (art.length > 1 ? `<span class="fnode-pips">${art.slice(1, 4).map((e) => `<img src="${esc(e.icon)}" alt="" title="${esc(e.name)}" draggable="false">`).join('')}</span>` : '');
  });
}

function paint(hover) {
  if (!graph) return;
  const focus = hover || selected;
  const near = new Set(focus ? [focus] : []);
  if (focus) graph.edges.forEach((e) => { if (e.from === focus) near.add(e.to); if (e.to === focus) near.add(e.from); });
  $$('.fnode', nodesEl).forEach((el) => {
    const n = graph.byId.get(el.dataset.id);
    el.classList.toggle('dim', !eraMatch(n) || (!!focus && !near.has(n.id)));
    el.classList.toggle('selected', n.id === selected);
  });
  $$('.edge', edgesEl).forEach((el) => {
    const a = graph.byId.get(el.dataset.from), b = graph.byId.get(el.dataset.to);
    const lit = focus && (el.dataset.from === focus || el.dataset.to === focus);
    el.classList.toggle('lit', !!lit);
    el.classList.toggle('dim', !eraMatch(a) || !eraMatch(b) || (!!focus && !lit));
  });
}

const tipLines = (lines) => (lines || []).map((l) => `<div class="tip-line">${esc(l)}</div>`).join('');

function renderSide() {
  const an = state.analysis;
  if (!an) { side.innerHTML = '<div class="side-empty"><h3>What you get</h3><p>Claude reads every card on the board, works out what feeds what, and draws it here: gear and passives on the left, skills in the middle, payoffs on the right.</p><p>Gaps, 1.0 changes and next steps appear in this panel.</p></div>'; return; }
  const n = selected && graph?.byId.get(selected);
  if (n) {
    const t = TYPES[n.type];
    const links = graph.edges.filter((e) => e.from === n.id || e.to === n.id).map((e) => {
      const other = graph.byId.get(e.from === n.id ? e.to : e.from);
      const out = e.from === n.id;
      return `<div class="tip-link" data-go="${esc(other.id)}"><span style="color:${EDGES[e.kind].color}">${out ? '→' : '←'} ${esc(EDGES[e.kind].label)}</span> ${esc(other.label)}${e.label ? `<em> · ${esc(e.label)}</em>` : ''}</div>`;
    }).join('');
    const cards = (n.cards || []).map((id) => state.board.cards.find((c) => c.id === id)).filter(Boolean);
    const art = n.type === 'gap' ? [] : withArt(n);
    const thumbs = cards.map((c) => c.type === 'note'
      ? `<button class="tip-card note" data-card="${c.id}">note</button>`
      : `<button class="tip-card" data-card="${c.id}"><img src="${esc(c.src)}" alt=""></button>`).join('');
    side.innerHTML = `
      <div class="tip" style="--c:${t.color}">
        <div class="tip-head">${art.length ? `<div class="side-art">${art.map((e) => `<a href="${esc(e.url)}" target="_blank" rel="noopener" data-codex="${esc(e.slug)}" class="kind-${e.kind}"><img src="${esc(e.icon)}" alt="${esc(e.name)}"></a>`).join('')}</div>` : ''}<div class="tip-name">${esc(n.label)}</div><div class="tip-kind">${t.label}</div></div>
        <div class="tip-meta">${n.era ? `<span class="era-${n.era}">${ERA[n.era] || esc(n.era)}</span>` : ''}<span>${esc(n.confidence || 'solid')}</span></div>
        ${n.summary ? `<div class="tip-sep"></div><div class="tip-sum">${esc(n.summary)}</div>` : ''}
        ${n.detail?.length ? `<div class="tip-sep"></div>${tipLines(n.detail)}` : ''}
        ${links ? `<div class="tip-sep"></div>${links}` : ''}
        ${thumbs ? `<div class="tip-sep"></div><div class="tip-cards">${thumbs}</div>` : ''}
      </div>
      <button class="btn-mini side-back">Back to overview</button>`;
    $('.side-back', side).onclick = () => { selected = null; paint(); renderSide(); };
    $$('[data-go]', side).forEach((el) => { el.onclick = () => { selected = el.dataset.go; paint(); renderSide(); }; });
    $$('[data-card]', side).forEach((el) => { el.onclick = () => { setView('board'); emit('focus-card', el.dataset.card); }; });
    return;
  }
  const sec = (title, items, fn) => (items?.length ? `<section class="side-sec"><h3>${title}</h3>${items.map(fn).join('')}</section>` : '');
  side.innerHTML =
    sec('Tree keywords to aim for', an.keywords, (k) => `<div class="side-item kw prio-${esc(k.priority || 'strong')}"><button class="kw-word" data-kw="${esc(k.keyword)}" title="Find this on the passive tree">${esc(k.keyword)}</button> <span class="impact">${esc(k.priority || 'strong')}</span>${k.era && k.era !== 'both' ? ` <span class="impact era-${esc(k.era)}">${ERA[k.era] || esc(k.era)}</span>` : ''}${k.verified === false ? ' <span class="impact">unverified</span>' : ''}<p>${esc(k.why || '')}</p>${k.nodes?.length ? `<p class="kw-nodes">${k.nodes.map(esc).join(' · ')}</p>` : ''}</div>`) +
    sec('Skip these', an.avoid, (k) => `<div class="side-item avoid"><b>${esc(k.keyword)}</b><p>${esc(k.why || '')}</p></div>`) +
    sec('Gaps', an.gaps, (g) => `<div class="side-item sev-${esc(g.severity || 'medium')}"><b>${esc(g.title)}</b><p>${esc(g.detail || '')}</p></div>`) +
    sec('What 1.0 changes', an.changes, (c) => `<div class="side-item"><b>${esc(c.title)}</b> <span class="impact impact-${esc(c.impact || 'unknown')}">${esc(c.impact || 'unknown')}</span>${c.confidence && c.confidence !== 'solid' ? ` <span class="impact">${esc(c.confidence)}</span>` : ''}<p>${esc(c.detail || '')}</p></div>`) +
    sec('Next steps', an.next, (s, i) => `<div class="side-item step"><span>${i + 1}</span><p>${esc(s)}</p></div>`) +
    sec('Claude needs from you', an.questions, (q) => `<div class="side-item ask"><p>${esc(q)}</p></div>`) +
    `<div class="side-foot">${an.at ? `Read ${new Date(an.at).toLocaleString()}` : ''} · click a node for its details</div>`;
  $$('[data-kw]', side).forEach((el) => { el.onclick = () => { setView('tree'); emit('tree-search', el.dataset.kw); }; });
}

// ---------- progress + wiring ----------
function showRun() {
  const r = state.run;
  const busy = r?.kind === 'analyse';
  $('#flow-progress').hidden = !busy;
  if (busy) {
    const log = $('#flow-log');
    log.replaceChildren(...r.log.filter((e) => e.type === 'tool' || e.type === 'text').slice(-7).map((e) => h('div', { class: e.type }, e.type === 'text' ? 'Thinking it through…' : e.text)));
  }
}

export function initFlow() {
  let drag = null;
  canvas.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.fnode, .flow-progress, .flow-legend')) return;
    drag = { x: e.clientX - view.x, y: e.clientY - view.y, moved: false };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => { if (!drag) return; drag.moved = true; view.x = e.clientX - drag.x; view.y = e.clientY - drag.y; applyView(); });
  canvas.addEventListener('pointerup', () => { if (drag && !drag.moved && selected) { selected = null; paint(); renderSide(); } drag = null; });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = canvas.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
    const k = clamp(view.k * Math.exp(-e.deltaY * 0.0015), 0.2, 2.2);
    view.x = px - ((px - view.x) / view.k) * k; view.y = py - ((py - view.y) / view.k) * k; view.k = k;
    applyView();
  }, { passive: false });

  $('#flow-fit').onclick = fit;
  $('#flow-orient').onclick = () => {
    dir = dir === 'tb' ? 'lr' : 'tb';
    localStorage.setItem('loom.flow.dir', dir);
    render();
  };
  paintDir();
  $$('#flow-era button').forEach((b) => { b.onclick = () => { era = b.dataset.era; $$('#flow-era button').forEach((x) => x.classList.toggle('on', x === b)); paint(); }; });
  $('#flow-stop').onclick = () => api('/api/stop', { method: 'POST' }).catch((e) => toast(e.message, 'bad'));

  on('analysis', () => { selected = null; render(); });
  on('codex-loaded', () => { paintArt(); if (selected) renderSide(); });
  on('run', showRun);
  on('view', (v) => { if (v === 'flow') requestAnimationFrame(fit); });
  window.addEventListener('resize', () => { if (state.view === 'flow') fit(); });
  applyView();
}
