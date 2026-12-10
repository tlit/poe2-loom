// The Flow view: draws the analysis as a left-to-right chart of gems, gear and
// passives feeding mechanics and payoffs, with item-tooltip style details.
import { state, api, on, emit, h, $, $$, esc, clamp, setView, toast, forPlayer } from './core.js';
import { codexIn, grantLinks, codexByName, grantsOf } from './codex.js';
import { itemsForNode, nodesForItem, SLOTS } from './gear.js';
import { exportChart } from './export.js';
import { collectNotes, drawNotes, showNoteTip, hideNoteTip, pinNoteTip, pinCardTip, unpinNoteTip, pinnedNote, settled } from './flow-notes.js';
import { showLooseEnds } from './reading.js';
import { askCounsel, askAbout } from './chat.js';

const SLOT_LABEL = new Map(SLOTS.map((s) => [s.id, s.label.replace(/s$/, '')]));
let grantSig = '';
const grantKey = (gs) => gs.map((g) => `${g.item.id}>${g.grant.skill}>${g.targets.map((t) => t.id).join(',')}`).join('|');

const W = 236, H = 78;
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
  // drawn by Loom, not the analysis: an item and the skill its card grants
  grants: { color: '#e9b866', label: 'grants' },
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
// rings round grouped concepts; the layout keeps groups together either way
let showRings = localStorage.getItem('loom.flow.rings') !== 'off';
// gaps and gotchas as red crayon notes on the background (a gap node becomes one, instead of a box)
let showNotes = localStorage.getItem('loom.flow.notes') !== 'off';

// ---------- layout ----------
// grants: [{ item, entry, grant, targets }] from codex.js grantLinks(). A granted skill is part of its item:
// the first node it shows up as is drawn inside the item's box, underneath it, as its own card, and laid out
// as one compound node with the item. A grant with no node in the chart gets a faint card there instead.
// Other targets of the same grant keep a "grants" edge.
const SUB_GAP = 22, SUB_H = H - 6, SUB_INSET = 8, SUB_PAD = 8;
// A skill's socketed supports (analysis node "supports": [names]) sit in a strip of gem icons along the bottom of
// its card. The card grows by GEM_H, so lines and notes route round the strip as part of the card.
const GEM_H = 36;
const gemsOf = (n) => (Array.isArray(n?.supports) ? n.supports.map((g) => String(typeof g === 'object' && g ? g.name ?? '' : g ?? '').trim()).filter(Boolean) : []);
const gemH = (n) => (gemsOf(n).length ? GEM_H : 0);

function layout(an, vertical = false, grants = [], cgap = null) {
  const all = (an.nodes || []).filter((n) => n && n.id).map((n) => ({ ...n, id: String(n.id), label: String(n.label ?? n.id), type: TYPES[n.type] ? n.type : 'mechanic' }));
  const byId = new Map(all.map((n) => [n.id, n]));
  const seen = new Set();
  const edges = (an.edges || []).filter((e) => {
    const key = `${e.from}>${e.to}`;
    if (!byId.has(e.from) || !byId.has(e.to) || e.from === e.to || seen.has(key)) return false;
    seen.add(key); return true;
  }).map((e) => ({ ...e, kind: EDGES[e.kind] && e.kind !== 'grants' ? e.kind : 'enables' }));
  // ---- compounds: an item hosts the skills it grants ----
  // The skill itself goes inside the item, as its own card: the node named after it if the chart has one,
  // otherwise a card Loom makes from the skill's Codex entry. What the skill makes or does (The Hollow Mask
  // grants Wildwood's Gifts, which makes Ancient Blooms) stays a node of its own, fed by the skill's card.
  const hostOf = new Map(); // node id inside a compound -> host (item) id
  const subsOf = new Map(); // host id -> [{ node, grant, entry }]
  const grantOf = new Map(); // skill card id -> the grant it stands for
  const link = (from, to, skill) => {
    const ex = edges.find((e) => (e.from === from && e.to === to) || (e.from === to && e.to === from));
    if (ex) ex.grant = skill;
    else edges.push({ from, to, kind: 'grants', label: '', grant: skill, derived: true });
  };
  for (const g of grants) {
    const i = g.item.id, skill = g.grant.skill;
    if (!byId.has(i) || hostOf.has(i)) continue;
    const named = (t) => byId.has(t.id) && t.id !== i && !hostOf.has(t.id) && !subsOf.has(t.id) && byId.get(t.id).label.toLowerCase().includes(skill.toLowerCase());
    let sk = byId.get(g.targets.find(named)?.id);
    if (!sk) {
      const lines = g.grant.entry?.eras?.one?.lines || g.grant.entry?.eras?.pre?.lines || [];
      const text = (c) => lines.filter((l) => l.c === c && l.t).map((l) => l.t.replace(/\{\{|\}\}/g, ''));
      const item = byId.get(i);
      sk = {
        id: `granted:${i}:${skill}`, type: 'skill', label: skill, derived: true, era: item.era, confidence: 'solid',
        summary: text('desc')[0] || text('mod').slice(0, 2).join('; ') || `Granted by ${g.entry.name}`,
        detail: text('mod'),
      };
      all.push(sk); byId.set(sk.id, sk);
    }
    hostOf.set(sk.id, i);
    grantOf.set(sk.id, g);
    (subsOf.get(i) || subsOf.set(i, []).get(i)).push({ node: sk, grant: g.grant, entry: g.entry });
    link(i, sk.id, skill);
    // what the skill makes hangs off the skill's card: an analysis edge from the item to it now starts at the skill
    for (const t of g.targets) {
      if (t.id === sk.id || !byId.has(t.id)) continue;
      const ex = edges.find((e) => e.from === i && e.to === t.id);
      if (ex && !edges.some((e) => e.from === sk.id && e.to === t.id)) { ex.from = sk.id; ex.grant = skill; }
      else link(sk.id, t.id, skill);
    }
  }
  const rep = (id) => hostOf.get(id) || id;
  const nodes = all.filter((n) => !hostOf.has(n.id)); // what the layout places
  for (const n of nodes) {
    const subs = subsOf.get(n.id) || [];
    n.w = W; n.h = H + gemH(n) + (subs.length ? subs.reduce((t, s) => t + SUB_GAP + SUB_H + gemH(s.node), 0) + SUB_PAD : 0);
    if (subs.length) n.subs = subs;
  }
  // an edge inside a compound is not drawn: the box itself says they belong together
  edges.forEach((e) => { if (rep(e.from) === rep(e.to)) e.internal = true; });

  // layering ignores "conflicts" (they are tensions, not flow) and breaks cycles. Absorbed nodes count as their host.
  // A compound is entered through its item and left through its skill cards. So when the item feeds something
  // that feeds back into its own skill (Bijouborne → Ruby Charm → Cast on Charm Use), the item's link decides
  // the order and the link into the skill card is the one that turns back: a short hook to the card's side.
  const fseen = new Set(), fout = new Map();
  const reaches = (from, to) => {
    const stack = [from], seenR = new Set();
    while (stack.length) { const x = stack.pop(); if (x === to) return true; if (seenR.has(x)) continue; seenR.add(x); stack.push(...(fout.get(x) || [])); }
    return false;
  };
  const flow = [];
  const live = edges.filter((e) => e.kind !== 'conflicts' && !e.internal);
  for (const e of [...live.filter((x) => !hostOf.has(x.to)), ...live.filter((x) => hostOf.has(x.to))]) {
    const a = rep(e.from), b = rep(e.to), k = `${a}>${b}`;
    if (fseen.has(k)) continue;
    if (hostOf.has(e.to) && reaches(b, a)) { e.hook = true; continue; } // into a skill card against the flow
    fseen.add(k); flow.push([a, b]); (fout.get(a) || fout.set(a, []).get(a)).push(b);
  }
  const outs = new Map(nodes.map((n) => [n.id, []]));
  const indeg = new Map(nodes.map((n) => [n.id, 0]));
  flow.forEach(([a, b]) => { outs.get(a).push(b); indeg.set(b, indeg.get(b) + 1); });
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
  layers.forEach((L) => L.forEach((n, i) => pos.set(n.id, (i + 0.5) / L.length)));
  for (let it = 0; it < 8; it++) {
    const order = it % 2 ? [...layers].reverse() : layers;
    for (const L of order) {
      const bary = new Map(L.map((n) => { const ns = neigh.get(n.id); return [n.id, ns.length ? ns.reduce((s, m) => s + pos.get(m), 0) / ns.length : pos.get(n.id)]; }));
      L.sort((a, b) => bary.get(a.id) - bary.get(b.id));
      L.forEach((n, i) => pos.set(n.id, (i + 0.5) / L.length));
    }
  }

  // ---- groups: the analysis names them, or we find them. A member inside a compound counts as its host. ----
  const groups = [];
  const groupOf = new Map();
  for (const g of resolveGroups(an, all, edges, byId)) {
    const members = [];
    for (const m of g.members) { const r = byId.get(rep(m.id)); if (!groupOf.has(r.id)) { groupOf.set(r.id, g); members.push(r); } }
    if (members.length >= 2) groups.push({ ...g, members });
    else members.forEach((m) => groupOf.delete(m.id));
  }
  groups.forEach((g) => g.members.forEach((n) => groupOf.set(n.id, g)));

  // coordinates. p runs along the flow (one column per layer), c across it. Left to right: p = x, c = y.
  // Top down: swapped. Nodes differ in size (a compound is taller), so spacing is by each node's own size.
  // Each group is laid out on its own as a block (its members keep their layers), then every block, and every
  // ungrouped node as a block of one, is packed into the free space nearest the things it connects to. Blocks
  // never overlap, so a ring drawn round a group holds only that group.
  // Gaps are kept near even in both directions, so the chart neither sprawls along the flow nor crams across it.
  // Left to right, the gap between two columns grows only as far as the widest label on a link through it needs.
  const CGAP = cgap ?? (vertical ? 40 : 42), PGAP = vertical ? 88 : 84;
  const gapAfter = layers.map(() => PGAP);
  if (!vertical) for (const e of edges) {
    if (!e.label || e.internal) continue;
    const la = layer.get(rep(e.from)), lb = layer.get(rep(e.to));
    if (la === undefined || lb === undefined || la === lb) continue;
    // a long label is split (see placeLabels): the gap needs room for its longest line
    const lines = e.label.length > TAG_LONG ? splitLabel(e.label, e.label.length > TAG_LONG * 2 ? 3 : 2) ?? splitLabel(e.label, 2) ?? [e.label] : [e.label];
    const need = Math.min(150, Math.max(...lines.map((l) => l.length)) * 6.6 + 40);
    if (Math.abs(lb - la) === 1) { const l = Math.min(la, lb); gapAfter[l] = Math.max(gapAfter[l], need); }
  }
  // and as wide as the bends of the links through it need (gapExtra: filled in by render after a first try)
  gapAfter.forEach((g, l) => { gapAfter[l] = g + (gapExtra[l] || 0); });
  const PAD = RING_PAD, LBL = RING_LABEL;
  const sz = (n) => (vertical ? n.w : n.h); // across the flow
  const ln = (n) => (vertical ? n.h : n.w); // along it
  // ring padding across the flow, and along it (the label sits on the top edge, which is "across" left to right
  // and "along" top down)
  const padC0 = vertical ? PAD : PAD + LBL, padC1 = PAD, padP0 = vertical ? PAD + LBL : PAD, padP1 = PAD;
  const layerOf = (n) => layer.get(n.id);
  const layerLen = layers.map((L) => Math.max(vertical ? H : W, ...L.map(ln)));
  const P = [0];
  layerLen.forEach((len, l) => { P[l + 1] = P[l] + len + gapAfter[l]; });

  const blocks = [];
  for (const g of groups) {
    const byLayer = new Map();
    g.members.forEach((n) => { const l = layerOf(n); (byLayer.get(l) || byLayer.set(l, []).get(l)).push(n); });
    const span = (L) => L.reduce((s, n) => s + sz(n), 0) + CGAP * (L.length - 1);
    const ext = Math.max(...[...byLayer.values()].map(span)); // cross extent of the block's contents
    // start centred per column in barycentre order, then align with in-group neighbours, staying inside the block
    byLayer.forEach((L) => {
      L.sort((a, b) => pos.get(a.id) - pos.get(b.id));
      let at = (ext - span(L)) / 2;
      L.forEach((n) => { n.lc = at; at += sz(n) + CGAP; });
    });
    const inGroup = (n) => neigh.get(n.id).map((m) => byId.get(m)).filter((m) => groupOf.get(m.id) === g);
    for (let it = 0; it < 10; it++) {
      byLayer.forEach((L) => {
        const want = new Map(L.map((n) => { const ns = inGroup(n); return [n.id, ns.length ? ns.reduce((s, m) => s + m.lc + sz(m) / 2, 0) / ns.length - sz(n) / 2 : n.lc]; }));
        L.sort((a, b) => want.get(a.id) - want.get(b.id));
        const placed = [];
        L.forEach((n, i) => { placed[i] = i ? Math.max(want.get(n.id), placed[i - 1] + sz(L[i - 1]) + CGAP) : want.get(n.id); });
        const shift = placed.reduce((s, v, i) => s + (v - want.get(L[i].id)), 0) / L.length;
        // slide the run back by the average error, but keep it inside [0, ext]
        const last = L.length - 1;
        const s = clamp(shift, placed[last] + sz(L[last]) - ext, placed[0]);
        L.forEach((n, i) => { n.lc = placed[i] - s; });
      });
    }
    const ls = [...byLayer.keys()];
    // a link between two of the group's own cards with a column of it between them is routed round that column:
    // the group is wider across the flow by a lane for each, so the line stays inside it and clear of its border
    const skips = edges.filter((e) => !e.internal && groupOf.get(rep(e.from)) === g && groupOf.get(rep(e.to)) === g &&
      ls.some((l) => l > Math.min(layer.get(rep(e.from)), layer.get(rep(e.to))) && l < Math.max(layer.get(rep(e.from)), layer.get(rep(e.to))))).length;
    g.room = skips ? LANE_ROOM + ROUTE_GAP * (Math.min(skips, 3) - 1) : 0;
    blocks.push({ group: g, members: g.members, l0: Math.min(...ls), l1: Math.max(...ls), h: ext + padC0 + padC1 + 2 * g.room, off: padC0 + g.room, ring: true });
  }
  nodes.filter((n) => !groupOf.has(n.id)).forEach((n) => { n.lc = 0; blocks.push({ members: [n], l0: layerOf(n), l1: layerOf(n), h: sz(n), off: 0, ring: false }); });

  // packing order: big groups first, then the busiest loose nodes, payoffs last so they settle beside what feeds them
  const degree = (b) => b.members.reduce((s, n) => s + neigh.get(n.id).length, 0);
  blocks.sort((a, b) => (b.ring - a.ring) || (a.members[0].type === 'payoff') - (b.members[0].type === 'payoff') || b.members.length - a.members.length || degree(b) - degree(a));
  const placed = [];
  const spanP = (b) => [P[b.l0] - (b.ring ? padP0 : 0), P[b.l1] + Math.max(...b.members.filter((n) => layerOf(n) === b.l1).map(ln)) + (b.ring ? padP1 : 0)];
  const GAP = CGAP * 1.4;
  const clash = (b, top) => {
    const [p0, p1] = spanP(b);
    return placed.some((o) => { const [q0, q1] = spanP(o); return p0 < q1 + 8 && q0 < p1 + 8 && top < o.top + o.h + GAP && o.top < top + b.h + GAP; });
  };
  const centre = (n) => n.top + n.lc + sz(n) / 2; // absolute cross centre of a placed node
  for (const b of blocks) {
    const ids = new Set(b.members.map((n) => n.id));
    const outside = b.members.flatMap((n) => neigh.get(n.id)).filter((m) => !ids.has(m)).map((m) => byId.get(m)).filter((m) => m.top !== undefined);
    // the block's own centre of mass, weighted towards the members with outside links
    const anchor = outside.length ? outside.reduce((s, m) => s + centre(m), 0) / outside.length : null;
    const selfMid = b.members.reduce((s, n) => s + b.off + n.lc + sz(n) / 2, 0) / b.members.length;
    let top;
    if (!placed.length) top = 0;
    else {
      const wantTop = anchor === null ? Math.max(...placed.map((o) => o.top + o.h)) + GAP : anchor - selfMid;
      const cands = [wantTop];
      placed.forEach((o) => { cands.push(o.top - GAP - b.h, o.top + o.h + GAP); });
      top = cands.filter((t) => !clash(b, t)).sort((x, y) => Math.abs(x - wantTop) - Math.abs(y - wantTop))[0];
      if (top === undefined) top = Math.max(...placed.map((o) => o.top + o.h)) + GAP;
    }
    b.top = top;
    b.members.forEach((n) => { n.top = top + b.off; });
    placed.push(b);
  }
  nodes.forEach((n) => { n.p = P[layerOf(n)]; n.c = n.top + n.lc; delete n.top; delete n.lc; });
  nodes.forEach((n) => { if (vertical) { n.x = n.c; n.y = n.p; } else { n.x = n.p; n.y = n.c; } });

  const rings = groups.map((g) => {
    const x0 = Math.min(...g.members.map((n) => n.x)), y0 = Math.min(...g.members.map((n) => n.y));
    const x1 = Math.max(...g.members.map((n) => n.x + n.w)), y1 = Math.max(...g.members.map((n) => n.y + n.h));
    const rx = vertical ? g.room : 0, ry = vertical ? 0 : g.room; // the lane room lies across the flow
    return { ...g, x: x0 - PAD - rx, y: y0 - PAD - LBL - ry, w: x1 - x0 + PAD * 2 + 2 * rx, h: y1 - y0 + PAD * 2 + LBL + 2 * ry };
  });
  const minX = Math.min(...nodes.map((n) => n.x), ...rings.map((r) => r.x)), minY = Math.min(...nodes.map((n) => n.y), ...rings.map((r) => r.y));
  nodes.forEach((n) => { n.x -= minX; n.y -= minY; });
  rings.forEach((r) => { r.x -= minX; r.y -= minY; });

  // cards inside a compound, stacked under the item
  for (const n of nodes) {
    let at = n.y + H + gemH(n); // under the item's own card and its gem strip
    for (const s of n.subs || []) {
      s.stripY = at; s.x = n.x + SUB_INSET; s.y = at + SUB_GAP; s.w = W - SUB_INSET * 2; s.h = SUB_H + gemH(s.node);
      at = s.y + s.h;
      if (s.node) Object.assign(s.node, { x: s.x, y: s.y, w: s.w, h: s.h, host: n.id });
    }
  }
  const bounds = {
    w: Math.max(...nodes.map((n) => n.x + n.w), ...rings.map((r) => r.x + r.w)),
    h: Math.max(...nodes.map((n) => n.y + n.h), ...rings.map((r) => r.y + r.h)),
  };
  // every node, hosts before the cards drawn inside them
  const drawn = [...nodes, ...all.filter((n) => hostOf.has(n.id))];
  // the group a card inside a compound belongs to is its host's
  hostOf.forEach((h, id) => { if (groupOf.has(h)) groupOf.set(id, groupOf.get(h)); });
  // where each column (row, top down) lies along the flow, in chart coordinates: the gaps are between them
  const shift = vertical ? minY : minX;
  const layerSpan = layers.map((L, l) => [P[l] - shift, P[l] + layerLen[l] - shift]);
  return { nodes: drawn, edges, byId, bounds, vertical, rings, groupOf, hostOf, grantOf, layerSpan };
}
// extra width for each column gap (by the index of the column before it), for the bends that need it
let gapExtra = [];

// ---------- groups ----------
// A group is a concept or mechanic several nodes serve together: the ignite loop, the Ward economy, the
// sustain engine. The analysis can name them ("groups" in lib/prompts.mjs). If it does not, they are found
// by community detection: nodes that link to each other more than to the rest of the chart belong together.
// Payoffs are left out of automatic groups, since everything feeds them and they would swallow the chart.
const RING_PAD = 16, RING_LABEL = 22;
const LANE_ROOM = 26; // extra padding for a lane inside a group: past a card's clearance, and RING_CLEAR off the border
const RING_COLORS = ['#c8a86a', '#3fb8ae', '#a884d8', '#d98a45', '#7fbf8a', '#7f9bd1', '#c7566a', '#e9d7a5'];
const EDGE_WEIGHT = { grants: 1.6, triggers: 1.2, enables: 1, sustains: 1, converts: 1, scales: 0.7, requires: 0.6, conflicts: 0 };

function resolveGroups(an, nodes, edges, byId) {
  const taken = new Set();
  const named = (Array.isArray(an.groups) ? an.groups : []).map((g, i) => {
    const members = (g.nodes || []).filter((id) => byId.has(id) && !taken.has(id)).map((id) => (taken.add(id), byId.get(id)));
    return { id: g.id || `g${i}`, label: g.label || 'Group', note: g.note || '', color: g.color || RING_COLORS[i % RING_COLORS.length], members, auto: false };
  }).filter((g) => g.members.length >= 2);
  if (Array.isArray(an.groups)) return named; // the analysis decided: an empty list means no rings
  return autoGroups(nodes, edges, byId);
}

function autoGroups(nodes, edges, byId) {
  const pool = nodes.filter((n) => n.type !== 'payoff');
  if (pool.length < 4) return [];
  const ids = new Set(pool.map((n) => n.id));
  const adj = new Map(pool.map((n) => [n.id, new Map()]));
  for (const e of edges) {
    const w = EDGE_WEIGHT[e.kind] ?? 1;
    if (!w || !ids.has(e.from) || !ids.has(e.to)) continue;
    adj.get(e.from).set(e.to, (adj.get(e.from).get(e.to) || 0) + w);
    adj.get(e.to).set(e.from, (adj.get(e.to).get(e.from) || 0) + w);
  }
  const k = new Map(pool.map((n) => [n.id, [...adj.get(n.id).values()].reduce((s, w) => s + w, 0)]));
  const m2 = [...k.values()].reduce((s, v) => s + v, 0);
  if (!m2) return [];
  // one level of Louvain: move each node to the neighbouring community with the best modularity gain
  const com = new Map(pool.map((n) => [n.id, n.id]));
  const tot = new Map(pool.map((n) => [n.id, k.get(n.id)]));
  for (let pass = 0, moved = true; moved && pass < 20; pass++) {
    moved = false;
    for (const n of pool) {
      const id = n.id, ki = k.get(id), own = com.get(id);
      if (!ki) continue;
      const links = new Map();
      adj.get(id).forEach((w, m) => links.set(com.get(m), (links.get(com.get(m)) || 0) + w));
      tot.set(own, tot.get(own) - ki);
      let best = own, bestGain = (links.get(own) || 0) - (tot.get(own) * ki) / m2;
      links.forEach((w, c) => { const gain = w - (tot.get(c) * ki) / m2; if (gain > bestGain + 1e-9) { best = c; bestGain = gain; } });
      tot.set(best, tot.get(best) + ki);
      if (best !== own) { com.set(id, best); moved = true; }
    }
  }
  const sets = new Map();
  pool.forEach((n) => { const c = com.get(n.id); (sets.get(c) || sets.set(c, []).get(c)).push(n); });
  return [...sets.values()].filter((s) => s.length >= 2 && s.length < pool.length).sort((a, b) => b.length - a.length).map((members, i) => {
    // name it after its hub: the member most tied to the others
    const inner = (n) => [...adj.get(n.id)].filter(([m]) => com.get(m) === com.get(n.id)).reduce((s, [, w]) => s + w, 0);
    const hub = [...members].sort((a, b) => inner(b) - inner(a) || (a.type === 'gap') - (b.type === 'gap'))[0];
    const res = members.find((n) => n.type === 'resource');
    const label = res && res !== hub ? `${hub.label} · ${res.label}` : hub.label;
    return { id: `auto-${i}`, label, note: 'Found automatically: these nodes link to each other more than to the rest of the chart.', color: RING_COLORS[i % RING_COLORS.length], members, auto: true };
  });
}

// ---------- attachment points ----------
// Links that meet the same side of a box each get their own point on it, spread round the side's middle and
// ordered by where their other end lies, so they fan out without masking or crossing each other. Render runs
// the geometry twice: once to see which links share a side, then again with the points handed out.
let portRec = null, portMap = null, portKey = null;
// the more links share a side, the wider apart they sit (PORT_GROW more per extra link), as far as the side allows
const PORT_STEP = 14, PORT_GROW = 6, PORT_EDGE = 8;
function port(end, id, side, cross, lo, hi, other) {
  if (!portKey) return cross;
  const k = `${portKey}|${end}`;
  if (portRec) { portRec.push({ k, g: `${id}|${side}`, cross, lo, hi, other }); return cross; }
  return portMap?.get(k) ?? cross;
}
function assignPorts(rec) {
  const map = new Map(), groups = new Map();
  rec.forEach((r) => (groups.get(r.g) || groups.set(r.g, []).get(r.g)).push(r));
  groups.forEach((rs) => {
    if (rs.length < 2) return;
    rs.sort((a, b) => a.other - b.other || a.k.localeCompare(b.k));
    const room = rs[0].hi - rs[0].lo - PORT_EDGE * 2;
    const step = Math.min(PORT_STEP + PORT_GROW * (rs.length - 2), room / (rs.length - 1));
    const centre = (rs[0].lo + rs[0].hi) / 2;
    rs.forEach((r, i) => map.set(r.k, centre + (i - (rs.length - 1) / 2) * step));
  });
  return map;
}

// ---------- drawing links ----------
// Every link is drawn one way: straight runs in lanes along the flow, joined by rounded bends of one radius. It
// leaves its port straight, changes lane only in the open gaps between columns, runs straight past any column in
// its way, and comes into its arrowhead straight and square. So a line is either dead straight or clearly bent:
// never nearly straight, never a hard corner. Render plans every link's lanes first (planRoute), then settles them
// together (settleRoutes): a port moves onto its lane when that is only a nudge away, and the bends that share a
// gap get depths of their own, ordered so they nest instead of crossing. Then each is drawn (drawRoute).
// Worked in flow coordinates: p along the flow, c across it (left to right: p = x, c = y).
const BEND = 14; // corner radius
const STUB = 10; // straight out of a port before the first bend
const HEAD_RUN = 22; // straight into the arrowhead (a lit head is ~15 long, and a little more so no corner touches it)
const SNAP = 16; // a port this near its lane moves onto it, if its side has room: no tiny jogs
const ROUTE_M = 12; // clearance from a box
const ROUTE_GAP = 14; // two lines never share a lane or a bend: side by side they keep this far apart
const RING_CLEAR = 22; // and a lane keeps this far off a group's border, so it never reads as hugging the ring
let usedLanes = []; // { a0, a1, c, k }: each stretch of lane taken (a0..a1 along the flow, c across it) and whose it is, reset on each render

function edgeGeometry(a, b, e) {
  portKey = e ? `${e.from}>${e.to}` : null;
  if (e?.hook && b.host) return edgeHook(a, b);
  return graph?.vertical ? edgeDown(a, b) : edgeAcross(a, b);
}
// a port: which end, the box id and side, where it would sit, the side's extent, where the other end lies, and
// the side's own position (y for a top or bottom side, x for a left or right one)
const portSpec = (end, id, side, want, lo, hi, other, at) => ({ end, id, side, want, lo, hi, other, at });
const portAt = (q) => { const c = port(q.end, q.id, q.side, q.want, q.lo, q.hi, q.other); return graph.vertical ? [c, q.at] : [q.at, c]; };

// A link that turns back into a skill card inside a compound: left to right it leaves the source's near side
// and comes into the card's free side; top down it rises into the card's foot, beside the compound's own exit.
function edgeHook(a, b) {
  if (graph.vertical) {
    const host = graph.byId.get(b.host);
    const ax = a.x + a.w * 0.72, bx = b.x + b.w * 0.75;
    return planRoute(a, b, portSpec('s', a.id, 'T', ax, a.x, a.x + a.w, bx, a.y), portSpec('e', host.id, 'B', bx, host.x, host.x + host.w, ax, host.y + host.h));
  }
  const back = a.x >= b.x + b.w; // the source sits to the right of the card: come in from the right
  const ay = a.y + Math.min(a.h, H) / 2, by = b.y + b.h / 2;
  return planRoute(a, b, portSpec('s', a.id, back ? 'L' : 'R', ay, a.y, a.y + Math.min(a.h, H), by, back ? a.x : a.x + a.w),
    portSpec('e', b.id, back ? 'R' : 'L', by, b.y, b.y + b.h, ay, back ? b.x + b.w : b.x));
}

// The box an edge leaves from or arrives at. Left to right, a compound's own links use its item card (the top
// H of it) and a card inside it uses its own box. Top down, a card inside a compound uses the whole compound,
// so its links do not cross the item above it.
function endBox(n) {
  if (graph?.vertical) return n.host ? graph.byId.get(n.host) : n;
  return n.subs ? { x: n.x, y: n.y, w: n.w, h: H + gemH(n) } : n;
}

// top down: leave from the bottom edge, arrive on the top edge (or the other way round for a link running back up)
function edgeDown(na, nb) {
  const a = endBox(na), b = endBox(nb);
  const ia = na.host || na.id, ib = nb.host || nb.id; // top down a card inside a compound uses the compound's sides
  const ax = a.x + a.w / 2, bx = b.x + b.w / 2;
  if (b.y >= a.y + a.h - 1) return planRoute(na, nb, portSpec('s', ia, 'B', ax, a.x, a.x + a.w, bx, a.y + a.h), portSpec('e', ib, 'T', bx, b.x, b.x + b.w, ax, b.y));
  if (Math.abs(b.y - a.y) < H) return loopRoute(portSpec('s', ia, 'B', ax, a.x, a.x + a.w, bx, a.y + a.h), portSpec('e', ib, 'B', bx, b.x, b.x + b.w, ax, b.y + b.h));
  return planRoute(na, nb, portSpec('s', ia, 'T', ax, a.x, a.x + a.w, bx, a.y), portSpec('e', ib, 'B', bx, b.x, b.x + b.w, ax, b.y + b.h));
}
// left to right: leave from the right edge, arrive on the left (or the other way round for a link running back)
function edgeAcross(na, nb) {
  const a = endBox(na), b = endBox(nb);
  const ay = a.y + a.h / 2, by = b.y + b.h / 2;
  if (b.x >= a.x + a.w - 1) return planRoute(na, nb, portSpec('s', na.id, 'R', ay, a.y, a.y + a.h, by, a.x + a.w), portSpec('e', nb.id, 'L', by, b.y, b.y + b.h, ay, b.x));
  if (Math.abs(b.x - a.x) < W / 2) return loopRoute(portSpec('s', na.id, 'R', ay, a.y, a.y + a.h, by, a.x + a.w), portSpec('e', nb.id, 'R', by, b.y, b.y + b.h, ay, b.x + b.w));
  return planRoute(na, nb, portSpec('s', na.id, 'L', ay, a.y, a.y + a.h, by, a.x), portSpec('e', nb.id, 'R', by, b.y, b.y + b.h, ay, b.x + b.w));
}

// Two cards in the same column (row, top down): out past them both and back in, a square loop with round corners.
function loopRoute(sp, ep) {
  const s = portAt(sp), e = portAt(ep), V = graph.vertical, out = 34;
  if (V) { const y = Math.max(s[1], e[1]) + out; return { loop: [s, [s[0], y], [e[0], y], e] }; }
  const x = Math.max(s[0], e[0]) + out;
  return { loop: [s, [x, s[1]], [x, e[1]], e] };
}

// A link's lanes. A route kept out of other groups' padding can be pushed behind a card: then the route without that rule.
function planRoute(na, nb, sp, ep) {
  const s = portAt(sp), e = portAt(ep);
  const taken = usedLanes.slice(); // lanes the first try takes are given back if it is not kept
  const r = laneRoute(na, nb, s, e, true);
  if (!r.behind) return { ...r, sp, ep };
  usedLanes = taken;
  return { ...laneRoute(na, nb, s, e, false), sp, ep };
}
function laneRoute(na, nb, s, e, padded) {
  const V = graph.vertical;
  // a link running against the flow is routed the same way, in a mirrored frame (p counted backwards)
  const dir = (V ? e[1] - s[1] : e[0] - s[0]) < 0 ? -1 : 1;
  const P = (pt) => (V ? { p: pt[1] * dir, c: pt[0] } : { p: pt[0] * dir, c: pt[1] });
  const XY = (p, c) => (V ? [c, p * dir] : [p * dir, c]);
  const span = (a, b) => (dir > 0 ? [a, b] : [-b, -a]);
  const skip = new Set([na.id, nb.id, na.host, nb.host].filter(Boolean));
  const frame = (x, y, w, h) => { const [p0, p1] = V ? span(y, y + h) : span(x, x + w); return V ? { p0, p1, c0: x, c1: x + w } : { p0, p1, c0: y, c1: y + h }; };
  const boxes = graph.nodes.filter((n) => !n.host && !skip.has(n.id)).map((n) => frame(n.x, n.y, n.w, n.h));
  const rings = showRings ? graph.rings.map((g) => frame(g.x, g.y, g.w, g.h)) : [];
  // a group neither end belongs to is in the way like a box: the link goes round it, not through it
  const foreign = showRings ? graph.rings.filter((g) => !g.members.some((m) => skip.has(m.id))).map((g) => frame(g.x, g.y, g.w, g.h)) : [];
  const S = P(s), E = P(e);
  // the columns strictly between the two ends, each with the boxes in it
  let cols = [];
  for (const b of boxes) {
    if (b.p0 < S.p + 1 || b.p1 > E.p - 1) continue;
    const col = cols.find((k) => Math.abs(k.p0 - b.p0) < 4);
    if (col) { col.p1 = Math.max(col.p1, b.p1); col.boxes.push(b); } else cols.push({ p0: b.p0, p1: b.p1, boxes: [b] });
  }
  cols.sort((a, b) => a.p0 - b.p0);
  // where a group it does not belong to lies across its way with no column of cards there (its padding, or the
  // part beyond the ends' own columns), that stretch is a column too, empty but for the group to keep out of
  // (only round the columns of cards: the open gaps next to the two end cards stay open, for the bends out of
  // and into them, and so that widening a gap gives those bends the room)
  const real0 = cols.length ? cols[0].p0 - 40 : 0, real1 = cols.length ? cols[cols.length - 1].p1 + 40 : 0;
  for (const r of padded && cols.length ? foreign : []) {
    let parts = [[Math.max(r.p0, real0, S.p + STUB + 2 * BEND + 12), Math.min(r.p1, real1, E.p - HEAD_RUN - 2 * BEND - 12)]];
    for (const col of cols) parts = parts.flatMap(([a, b]) => [[a, Math.min(b, col.p0 - 12)], [Math.max(a, col.p1 + 12), b]]);
    for (const [a, b] of parts) if (b - a > 16) cols.push({ p0: a, p1: b, boxes: [] });
  }
  cols.sort((a, b) => a.p0 - b.p0);
  // columns with no room between them to bend are one column: the lane holds straight through both
  const merged = [];
  for (const col of cols) {
    const last = merged[merged.length - 1];
    if (last && col.p0 - last.p1 < 2 * BEND + 16) { last.p1 = Math.max(last.p1, col.p1); last.boxes.push(...col.boxes); } else merged.push({ ...col, boxes: [...col.boxes] });
  }
  cols = merged;
  const legs = [{ c: S.c, p0: S.p, p1: S.p }];
  let c = S.c, behind = false;
  for (const [ci, col] of cols.entries()) {
    // a lane never runs along a group ring's border either, where it would read as part of the ring
    const edges = rings.filter((r) => r.p0 < col.p1 && r.p1 > col.p0).flatMap((r) => [r.c0, r.c1]);
    // the lanes other links hold anywhere along this stretch: the column and the gaps either side of it, where
    // this lane begins and ends (so it never runs along another link's way out of or into its port)
    const from = legs[legs.length - 1].p1, to = ci + 1 < cols.length ? cols[ci + 1].p0 - 6 : E.p;
    const a0 = Math.min(from * dir, to * dir), a1 = Math.max(from * dir, to * dir);
    const taken = usedLanes.filter((u) => u.k !== portKey && u.a0 < a1 && u.a1 > a0).map((u) => u.c);
    // and keeps out of the groups it does not belong to, where there is a lane outside them
    const away = foreign.filter((r) => r.p0 < col.p1 && r.p1 > col.p0);
    const clear = (v) => col.boxes.every((b) => v < b.c0 - ROUTE_M || v > b.c1 + ROUTE_M) && edges.every((x) => Math.abs(v - x) > RING_CLEAR) && taken.every((x) => Math.abs(v - x) >= ROUTE_GAP);
    // (on the side where it must come out: an end lying alongside the group, within its span, fixes the side, or
    // the lane would drop through the group to reach it)
    const side = (r) => {
      const at = (q) => (q.c < r.c0 ? -1 : q.c > r.c1 ? 1 : 0);
      const e2 = E.p < r.p1 ? at(E) : 0, s2 = S.p > r.p0 ? at(S) : 0;
      return e2 && s2 && e2 !== s2 ? 0 : e2 || s2;
    };
    const out = (v) => away.every((r) => { const k = side(r); return (v < r.c0 - RING_CLEAR && k <= 0) || (v > r.c1 + RING_CLEAR && k >= 0); });
    const all = [c, E.c, ...col.boxes.flatMap((b) => [b.c0 - ROUTE_M - 4, b.c1 + ROUTE_M + 4]), ...edges.flatMap((x) => [x - RING_CLEAR - 4, x + RING_CLEAR + 4]), ...taken.flatMap((x) => [x - ROUTE_GAP, x + ROUTE_GAP, x - 2 * ROUTE_GAP, x + 2 * ROUTE_GAP])];
    // nearest to where it is and where it is going, and every change of lane costs a bend
    const cost = (v) => Math.abs(v - c) + Math.abs(v - E.c) * 0.5 + (Math.abs(v - c) > 0.5 ? 40 : 0);
    const byCost = (a, b) => cost(a) - cost(b);
    let next = all.filter((v) => clear(v) && out(v)).sort(byCost)[0] ?? all.filter(clear).sort(byCost)[0];
    if (next === undefined) { next = c; behind = true; }
    legs.push({ c: next, p0: col.p0 - 6, p1: col.p1 + 6 });
    usedLanes.push({ a0, a1, c: next, k: portKey });
    c = next;
  }
  legs.push({ c: E.c, p0: E.p, p1: E.p });
  return { V, dir, XY, S, E, legs, boxes, behind: padded && behind };
}

// Settle every route together: ports nudged onto their lanes, then the depth of every bend.
function settleRoutes(routes) {
  const plans = routes.filter((r) => r && r.legs);
  // ports on each side, so a nudged port keeps its spacing
  const sides = new Map();
  const portsOn = (q) => sides.get(`${q.id}|${q.side}`) || [];
  for (const r of plans) for (const [q, end] of [[r.sp, 'S'], [r.ep, 'E']]) {
    const k = `${q.id}|${q.side}`; (sides.get(k) || sides.set(k, []).get(k)).push({ r, end });
  }
  const at = (o) => (o.end === 'S' ? o.r.S.c : o.r.E.c);
  // a port moves with the whole straight run out of it: every leg still on its lane goes too, or the run left
  // behind becomes a jog off the lane and back (seen 2026-12-09: three bends for 7px)
  const put = (r, end, to) => {
    const L = end === 'S' ? r.legs : [...r.legs].reverse(), from = L[0].c;
    for (const l of L) { if (Math.abs(l.c - from) > 0.5) break; l.c = to; }
    if (end === 'S') r.S.c = to; else r.E.c = to;
  };
  const nudge = (r, end, to) => {
    const q = end === 'S' ? r.sp : r.ep, list = portsOn(q);
    if (to < q.lo + PORT_EDGE || to > q.hi - PORT_EDGE) return false;
    const rest = list.filter((o) => !(o.r === r && o.end === end));
    if (rest.some((o) => Math.abs(at(o) - to) < PORT_STEP)) {
      // another point is in the way: the whole side moves over with it, if every other link there still has a
      // full bend to make after the move (none of them is straight, or would be left with a small jog)
      const d = to - (end === 'S' ? r.S.c : r.E.c);
      const lane = (o) => (o.end === 'S' ? o.r.legs[1].c : o.r.legs[o.r.legs.length - 2].c);
      const fits = (o) => { const v = at(o) + d; return v >= q.lo + PORT_EDGE && v <= q.hi - PORT_EDGE && Math.abs(lane(o) - at(o)) > 0.5 && Math.abs(lane(o) - v) >= 2 * BEND; };
      if (!rest.every(fits)) return false;
      rest.forEach((o) => put(o.r, o.end, at(o) + d));
    }
    put(r, end, to);
    return true;
  };
  for (const r of plans) {
    const L = r.legs, first = L.findIndex((l, i) => i > 0 && Math.abs(l.c - L[0].c) > 0.5);
    if (first > 0) { const d = Math.abs(L[first].c - L[0].c); if (d < SNAP && !nudge(r, 'S', L[first].c) && first === L.length - 1) nudge(r, 'E', L[0].c); }
    const n = L.length - 1;
    let last = -1;
    for (let i = n - 1; i >= 0; i--) if (Math.abs(L[i].c - L[n].c) > 0.5) { last = i; break; }
    if (last >= 0 && Math.abs(L[last].c - L[n].c) < SNAP) nudge(r, 'E', L[last].c);
  }
  // the bends: one wherever the lane changes, in the gap between the two legs, clear of boxes
  const turns = [];
  for (const r of plans) {
    const L = r.legs;
    r.turns = [];
    for (let i = 0; i + 1 < L.length; i++) {
      const A = L[i], B = L[i + 1];
      if (Math.abs(A.c - B.c) < 0.5) continue;
      const lo = A.p1 + (i === 0 ? STUB : 0), hi = B.p0 - (i + 1 === L.length - 1 ? HEAD_RUN : 0);
      // a lane change of at least two radii is two round corners; a smaller one is one smooth S (two tight corners
      // would read as a hard step). ext: how far along the flow it reaches either side of its middle
      const dc = Math.abs(B.c - A.c), small = dc < 2 * BEND - 0.5;
      const ext = small ? Math.min(BEND * 1.5, Math.max(8, dc * 1.2)) : BEND;
      const c0 = Math.min(A.c, B.c) - ROUTE_M, c1 = Math.max(A.c, B.c) + ROUTE_M;
      let ivs = [[lo + ext, hi - ext]];
      for (const b of r.boxes) if (b.c1 > c0 && b.c0 < c1) ivs = ivs.flatMap(([u, v]) => [[u, Math.min(v, b.p0 - ROUTE_M - ext)], [Math.max(u, b.p1 + ROUTE_M + ext), v]]).filter(([u, v]) => v >= u);
      const mid = (lo + hi) / 2;
      const iv = ivs.sort((x, y) => (y[1] - y[0] > 0) - (x[1] - x[0] > 0) || Math.abs((x[0] + x[1]) / 2 - mid) - Math.abs((y[0] + y[1]) / 2 - mid))[0];
      // too little room for it at all: it goes in the middle, and the gap is asked to widen
      const t = iv ? { r, i, ext, small, A: A.c, B: B.c, lo: iv[0], hi: iv[1] } : { r, i, ext, small, A: A.c, B: B.c, lo: mid, hi: mid, short: 2 * ext - (hi - lo) };
      // in absolute along-flow terms, so links running either way share one picture of the gap
      t.alo = Math.min(t.lo * r.dir, t.hi * r.dir); t.ahi = Math.max(t.lo * r.dir, t.hi * r.dir);
      t.low = r.dir > 0 ? A.c : B.c; t.high = r.dir > 0 ? B.c : A.c; // the lane on the near and the far side of the bend
      t.c0 = Math.min(A.c, B.c); t.c1 = Math.max(A.c, B.c);
      t.pos = (t.alo + t.ahi) / 2;
      turns.push(t); r.turns.push(t);
    }
  }
  // bends whose gaps overlap are placed together
  turns.sort((a, b) => a.alo - b.alo);
  const clusters = [];
  for (const t of turns) { const k = clusters[clusters.length - 1]; if (k && t.alo < k.end) { k.list.push(t); k.end = Math.max(k.end, t.ahi); } else clusters.push({ list: [t], end: t.ahi }); }
  const within = (v, t) => v > t.c0 + 0.5 && v < t.c1 - 0.5;
  const meets = (a, b) => a.c0 < b.c1 + ROUTE_GAP && b.c0 < a.c1 + ROUTE_GAP; // their cross runs would touch
  const over = []; // stretches of gap too narrow for the bends that share them: { at, need }
  for (const t of turns) if (t.short > 0) over.push({ at: (t.alo + t.ahi) / 2, need: t.short });
  for (const { list } of clusters) {
    if (list.length < 2) continue;
    // a bend whose cross run spans another link's near lane must come after that link's bend (or it cuts across
    // that lane), and one spanning the other's far lane must come before it
    const after = new Map(list.map((t) => [t, new Set()])); // t -> bends that must come before t
    for (const a of list) for (const b of list) {
      if (a === b || a.r === b.r) continue;
      if (within(b.low, a)) after.get(a).add(b);
      if (within(b.high, a)) after.get(b).add(a);
    }
    // an order that keeps as many of those as it can (a cycle means a crossing whatever is done)
    const order = [], left = new Set(list);
    while (left.size) {
      const ready = [...left].sort((x, y) => [...after.get(x)].filter((z) => left.has(z)).length - [...after.get(y)].filter((z) => left.has(z)).length || x.pos - y.pos);
      order.push(ready[0]); left.delete(ready[0]);
    }
    // each in its own depth, ROUTE_GAP from any earlier bend whose cross run it would touch, inside its gap
    // stacked from the near end of the gap, then the stack moved to the middle of the room it leaves
    order.forEach((t, i) => { t.pos = t.alo; for (const u of order.slice(0, i)) if (meets(t, u)) t.pos = Math.max(t.pos, u.pos + ROUTE_GAP); });
    const spill = Math.max(0, ...order.map((t) => t.pos - t.ahi));
    for (const t of order) if (t.pos - t.ahi > 0.5) over.push({ at: (t.alo + t.ahi) / 2, need: t.pos - t.ahi }); // each where it is: its own gap widens
    const slack = Math.min(...order.map((t) => t.ahi - t.pos));
    if (slack > 0) order.forEach((t) => { t.pos += slack / 2; });
    else order.forEach((t) => { t.pos = Math.min(t.pos, t.ahi); }); // no room: the gap is widened next round
  }
  for (const t of turns) t.q = t.pos * t.r.dir;
  return over;
}

// The route as points, corners rounded: straight, a bend of radius BEND (less where there is no room), straight.
function drawRoute(r) {
  if (r.loop) return roundPath(r.loop, r.loop.map(() => BEND));
  const f = (p, c) => { const [x, y] = r.XY(p, c); return `${Math.round(x * 10) / 10} ${Math.round(y * 10) / 10}`; };
  let d = `M${f(r.S.p, r.S.c)}`;
  for (const t of r.turns) {
    const sg = Math.sign(t.B - t.A);
    if (t.small) { // one S: straight up to it, then a smooth swing across
      d += ` L${f(t.q - t.ext, t.A)} C${f(t.q, t.A)}, ${f(t.q, t.B)}, ${f(t.q + t.ext, t.B)}`;
    } else { // round the corner, straight across, round the corner
      const k = Math.min(BEND, Math.abs(t.B - t.A) / 2);
      d += ` L${f(t.q - k, t.A)} Q${f(t.q, t.A)} ${f(t.q, t.A + sg * k)} L${f(t.q, t.B - sg * k)} Q${f(t.q, t.B)} ${f(t.q + k, t.B)}`;
    }
  }
  return d + ` L${f(r.E.p, r.E.c)}`;
}
function roundPath(pts, radii) {
  const f = (p) => `${Math.round(p[0] * 10) / 10} ${Math.round(p[1] * 10) / 10}`;
  let d = `M${f(pts[0])}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i - 1], q = pts[i], n = pts[i + 1];
    const l1 = Math.hypot(q[0] - p[0], q[1] - p[1]), l2 = Math.hypot(n[0] - q[0], n[1] - q[1]);
    if (l1 < 0.01 || l2 < 0.01) continue;
    const r = Math.min(radii[i], i === 1 ? l1 : l1 / 2, i === pts.length - 2 ? l2 : l2 / 2);
    const a = [q[0] - ((q[0] - p[0]) / l1) * r, q[1] - ((q[1] - p[1]) / l1) * r], b = [q[0] + ((n[0] - q[0]) / l2) * r, q[1] + ((n[1] - q[1]) / l2) * r];
    d += ` L${f(a)} Q${f(q)} ${f(b)}`;
  }
  return d + ` L${f(pts[pts.length - 1])}`;
}

// A group label's popup, in the chart's own tooltip dress, set beside the group (above, below or to a side,
// whichever hides the least of it) so the group it describes stays in view.
let ringTip;
function showRingTip(r, label) {
  ringTip ||= h('div', { class: 'fring-tip no-codex' });
  if (!ringTip.isConnected) document.body.append(ringTip);
  ringTip.style.setProperty('--g', r.color);
  const members = r.members.map((m) => m.label);
  ringTip.innerHTML = `<div class="fring-tip-head"><b>${esc(r.label)}</b><span>${r.auto ? 'Group · found automatically' : 'Group'}</span></div>` +
    (r.note ? `<div class="fring-tip-note">${esc(r.note)}</div>` : '') +
    `<div class="fring-tip-members">${members.map(esc).join(' · ')}</div><div class="fring-tip-hint">Click to pin and ask Counsel</div>`;
  ringTip.style.display = 'block';
  const ring = edgesEl.querySelector(`g.ring[data-group="${CSS.escape(r.id)}"] .ring-line`)?.getBoundingClientRect() || label.getBoundingClientRect();
  const lb = label.getBoundingClientRect(), tw = ringTip.offsetWidth, th = ringTip.offsetHeight, g = 12;
  const fit = ([x, y]) => [Math.min(Math.max(8, x), innerWidth - tw - 8), Math.min(Math.max(8, y), innerHeight - th - 8)];
  const keep = [ring, lb];
  const cover = ([x, y]) => keep.reduce((s, b) => s + Math.max(0, Math.min(x + tw, b.right) - Math.max(x, b.left)) * Math.max(0, Math.min(y + th, b.bottom) - Math.max(y, b.top)), 0);
  // above the label first (where the eye already is), then below the group, then either side of it
  const spots = [[lb.left, ring.top - th - g], [lb.left, ring.bottom + g], [ring.right + g, ring.top], [ring.left - tw - g, ring.top]].map(fit);
  let best = spots[0], least = cover(best);
  for (const s of spots.slice(1)) { const c = cover(s); if (c < least - 1) { best = s; least = c; } }
  ringTip.style.left = `${best[0]}px`; ringTip.style.top = `${best[1]}px`;
}
function hideRingTip() { if (ringTip) ringTip.style.display = 'none'; }

// The socketed supports as a row of gem icons under the card's head. Each gem with a Codex entry carries its
// slug, so hovering it shows the Codex card; a gem not in the Codex yet shows its initials and its name on hover.
function gemStrip(n, top) {
  const gems = gemsOf(n);
  if (!gems.length) return null;
  const initials = (name) => name.replace(/\b(I{1,3}|IV|V)\b/g, '').split(/\s+/).filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  return h('span', { class: 'fgems', style: { top: `${top}px` } },
    h('span', { class: 'fgems-key' }, 'Supports'),
    ...gems.map((name) => {
      const e = codexByName(name);
      return h('span', { class: `fgem${e ? '' : ' unknown'}`, dataset: e ? { codex: e.slug } : {}, title: e ? '' : `${name} (not in the Codex yet)`, 'aria-label': name },
        e?.icon ? h('img', { src: e.icon, alt: '', loading: 'lazy', draggable: 'false' }) : h('span', { class: 'fgem-glyph' }, initials(name)));
    }));
}

// ---------- link labels ----------
// Labels sit in their own layer above every line, so no line runs over one. Each tries points along its own
// line, middle first, and takes the first spot clear of boxes (drawn above the lines, so they would hide it),
// of labels already placed, and of group ring borders. A long label is split over two lines (three if very long),
// balanced at the spaces; a short one splits only when it will not fit on one line.
// If nothing is clear it takes the spot that covers least.
const TAG_H = 20, TAG_LINE = 12, TAG_PAD = 9, TAG_LONG = 18; // TAG_LONG: longer labels (in letters) prefer to split
// the words split over n lines at the spaces, as evenly as can be (the longest line as short as it can be)
function splitLabel(words, n) {
  const sp = [...words.matchAll(/ /g)].map((m) => m.index);
  if (n < 2 || sp.length < n - 1) return null;
  let best = null;
  const pick = (from, cuts) => {
    if (cuts.length === n - 1) {
      const at = [-1, ...cuts, words.length];
      const lines = at.slice(1).map((e, k) => words.slice(at[k] + 1, e));
      const worst = Math.max(...lines.map((l) => l.length));
      if (!best || worst < best.worst) best = { worst, lines };
      return;
    }
    for (let k = from; k < sp.length; k++) pick(k + 1, [...cuts, sp[k]]);
  };
  pick(0, []);
  return best.lines;
}
// where a group's name plate sits, in chart space (an estimate: the plate is drawn later)
const ringPlate = (r) => ({ x0: r.x + 12, y0: r.y - 15, x1: r.x + 20 + Math.min(r.w - 32, 34 + r.label.length * 9), y1: r.y + 14 });

function placeLabels(tagged) {
  if (!tagged.length) return [];
  const NS = 'http://www.w3.org/2000/svg';
  const layer = document.createElementNS(NS, 'g');
  layer.setAttribute('class', 'edge-labels');
  edgesEl.appendChild(layer);
  const boxes = graph.nodes.filter((n) => !n.host).map((n) => ({ x0: n.x, y0: n.y, x1: n.x + n.w, y1: n.y + n.h }));
  // the group names sit on the rims as plates: a tag must not cover one
  if (showRings) boxes.push(...graph.rings.map(ringPlate));
  const ringLines = showRings ? graph.rings.flatMap((r) => [
    { x0: r.x, y0: r.y, x1: r.x + r.w, y1: r.y }, { x0: r.x, y0: r.y + r.h, x1: r.x + r.w, y1: r.y + r.h },
    { x0: r.x, y0: r.y, x1: r.x, y1: r.y + r.h }, { x0: r.x + r.w, y0: r.y, x1: r.x + r.w, y1: r.y + r.h },
  ]) : [];
  const placed = [];
  const overlap = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
  const cost = (r) => {
    const grow = { x0: r.x0 - 3, y0: r.y0 - 3, x1: r.x1 + 3, y1: r.y1 + 3 };
    let c = 0;
    for (const b of boxes) c += overlap(grow, b) * 4;
    for (const p of placed) c += overlap(grow, p) * 3;
    for (const l of ringLines) if (l.x0 <= r.x1 && l.x1 >= r.x0 && l.y0 <= r.y1 && l.y1 >= r.y0) c += 60;
    return c;
  };
  const T = [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74, 0.18, 0.82, 0.12, 0.88];
  for (const t of tagged) {
    const g = edgesEl.querySelector(`.edge[data-tag="${t.i}"]`);
    const path = g?.querySelector('.edge-line');
    if (!path) continue;
    const words = t.e.label;
    const el = document.createElementNS(NS, 'g');
    el.setAttribute('class', 'edge edge-tag');
    el.dataset.from = t.e.from; el.dataset.to = t.e.to;
    el.innerHTML = `<g class="edge-label"><title>${esc(words)}</title><rect rx="10"/><text text-anchor="middle" fill="${t.color}"></text></g>`;
    layer.appendChild(el);
    const text = el.querySelector('text'), rect = el.querySelector('rect'), lab = el.querySelector('.edge-label');
    const setLines = (lines) => {
      text.innerHTML = lines.map((l, k) => `<tspan x="0" dy="${k ? TAG_LINE : 4 - (TAG_LINE / 2) * (lines.length - 1)}">${esc(l)}</tspan>`).join('');
      // measured when the chart is on screen; estimated when it is drawn while another view is showing
      const w = Math.max(...[...text.querySelectorAll('tspan')].map((s, k) => s.getComputedTextLength() || lines[k].length * 6.1)) + TAG_PAD * 2;
      const h = TAG_H + TAG_LINE * (lines.length - 1);
      rect.setAttribute('x', -w / 2); rect.setAttribute('y', -h / 2); rect.setAttribute('width', w); rect.setAttribute('height', h);
      rect.setAttribute('rx', lines.length > 1 ? 8 : 10);
      return { w, h };
    };
    // a long label: split first (into three if two lines would still be long), one line only as a last resort;
    // a short one: one line first, two if it will not fit
    const long = words.length > TAG_LONG;
    const two = splitLabel(words, 2), three = words.length > TAG_LONG * 2 ? splitLabel(words, 3) : null;
    const shapes = (long ? [three, two, [words]] : [[words], two]).filter(Boolean);
    const split = (lines) => (long ? lines.length === 1 : lines.length > 1); // the shape that costs a little extra
    const L = path.getTotalLength();
    let best = null;
    for (const lines of shapes) {
      const { w, h } = setLines(lines);
      for (const f of T) {
        const p = path.getPointAtLength(L * f);
        const r = { x0: p.x - w / 2, y0: p.y - h / 2, x1: p.x + w / 2, y1: p.y + h / 2 };
        const c = cost(r) + Math.abs(f - 0.5) * 20 + (split(lines) ? 15 : 0);
        if (!best || c < best.c) best = { c, lines, r, p };
        if (c < 25) break;
      }
      if (best.c < 25) break;
    }
    setLines(best.lines);
    lab.setAttribute('transform', `translate(${best.p.x} ${best.p.y})`);
    placed.push(best.r);
  }
  return placed;
}

// ---------- rendering ----------
const eraMatch = (n) => era === 'all' || n.era === 'both' || n.era === era || !n.era;

const presenting = () => document.body.classList.contains('presenting');
function setLegend() {
  const legend = $('#flow-legend');
  if (!legend) return;
  const d = legend.dataset;
  const want = presenting() ? d.presentOpen === '1' : d.userOpen ? d.userOpen === '1' : canvas.clientWidth > 1000;
  d.want = want ? '1' : '0';
  legend.open = want;
}

// The room the chart can use: the canvas, less any Counsel drawer lying over its right-hand side.
function room() {
  const r = canvas.getBoundingClientRect();
  let w = r.width;
  const c = $('#counsel');
  if (c && !presenting() && !document.body.classList.contains('no-counsel') && getComputedStyle(c).position === 'fixed') {
    const cr = c.getBoundingClientRect();
    if (cr.width && cr.left < r.right && cr.left > r.left + 200) w = cr.left - r.left;
  }
  return { r, w, h: r.height };
}

function applyView() { world.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.k})`; world.style.setProperty('--k', view.k); canvas.classList.toggle('distant', view.k < 0.62); }

// A card's name is never cut short: a long one is set a little smaller, and if it still does not fit it takes
// two lines (and the summary gives up a line for it).
function fitLabels() {
  const range = document.createRange();
  const over = (el) => { range.selectNodeContents(el); const k = view.k || 1; return range.getBoundingClientRect().width / k > el.clientWidth - 0.5 || el.scrollWidth > el.clientWidth; };
  for (const el of nodesEl.querySelectorAll('.fnode-label')) {
    el.style.fontSize = ''; el.classList.remove('two');
    el.closest('.fnode')?.classList.remove('long-name');
    if (!el.clientWidth || !over(el)) continue;
    const base = parseFloat(getComputedStyle(el).fontSize);
    let size = base;
    while (size > base * 0.8 && over(el)) { size -= 0.5; el.style.fontSize = size + 'px'; }
    if (over(el)) { el.style.fontSize = ''; el.classList.add('two'); el.closest('.fnode')?.classList.add('long-name'); }
  }
}

// The damage ledger: for a payoff (or anything fed by "scales" links), every multiplier upstream of it, nearest
// first, with what each link says. This is the "what makes the number big" view a theorycrafter wants.
function ledger(n) {
  if (!graph) return '';
  // only links that carry the number are followed back: what scales n, what scales those, what converts into them.
  // A card that conflicts with n (Sundered Armour on a Fire payoff) is never listed, however it connects.
  const CARRY = new Set(['scales', 'converts']);
  const clash = new Set(graph.edges.filter((e) => e.kind === 'conflicts' && (e.to === n.id || e.from === n.id)).map((e) => (e.to === n.id ? e.from : e.to)));
  const into = new Map();
  for (const e of graph.edges) if (!e.internal && CARRY.has(e.kind)) (into.get(e.to) || into.set(e.to, []).get(e.to)).push(e);
  const rows = [], seen = new Set([n.id]), listed = new Set();
  let frontier = [n.id];
  for (let depth = 0; depth < 3 && frontier.length; depth++) {
    const next = [];
    for (const id of frontier) for (const e of into.get(id) || []) {
      if (clash.has(e.from) || seen.has(e.from)) continue;
      seen.add(e.from); next.push(e.from);
      if (e.kind === 'scales' && !listed.has(e.from)) { listed.add(e.from); rows.push({ e, depth }); }
    }
    frontier = next;
  }
  if (n.type !== 'payoff' && rows.length < 2) return '';
  if (!rows.length) return '';
  const name = (id) => esc(graph.byId.get(id)?.label || id);
  return `<div class="tip-sep"></div><div class="tip-ledger"><div class="tip-ledger-h">What scales this</div>${rows.map(({ e, depth }) =>
    `<div class="tip-link" data-go="${esc(e.from)}"><b>${name(e.from)}</b>${depth ? ` <span class="via">via ${name(e.to)}</span>` : ''}${e.label ? `<em> · ${esc(e.label)}</em>` : ''}</div>`).join('')}</div>`;
}

// A clickable row in the side panel works from the keyboard as a button does.
function keyRow(el) {
  el.tabIndex = 0; el.setAttribute('role', 'button'); el.classList.add('no-codex');
  el.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); el.click(); } };
}

// Bring a node into the middle of the chart at a zoom you can read (never zooming out to do it).
// In Present the card is framed with its direct links, above a caption plate, at a size a stream can read.
function focusOn(id) {
  const n = graph?.byId.get(id);
  if (!n) return;
  const host = n.host ? graph.byId.get(n.host) || n : n;
  const { r, w: rw, h: rh } = room();
  if (!r.width) return;
  if (presenting()) {
    const cap = $('#present-caption');
    const capH = cap && !cap.hidden ? cap.offsetHeight + 24 : 0;
    const box = (m) => { const b = m.host ? graph.byId.get(m.host) || m : m; return [b.x, b.y, b.x + b.w, b.y + b.h]; };
    const ids = new Set([host.id]);
    for (const e of graph.edges) if (!e.internal && (e.from === n.id || e.to === n.id)) ids.add(e.from === n.id ? e.to : e.from);
    const bs = [...ids].map((i) => graph.byId.get(i)).filter(Boolean).map(box);
    let x0 = Math.min(...bs.map((b) => b[0])), y0 = Math.min(...bs.map((b) => b[1])), x1 = Math.max(...bs.map((b) => b[2])), y1 = Math.max(...bs.map((b) => b[3]));
    const pad = 70, top = 104, availH = Math.max(200, rh - capH - top - pad / 2);
    let k = clamp(Math.min((rw - pad * 2) / (x1 - x0), availH / (y1 - y0), 1.4), 0.1, 2.2);
    // a card with links far away: keep it readable and centred on the card rather than shrinking to a speck
    if (k < 0.8) { k = 0.8; x0 = x1 = host.x + host.w / 2; y0 = y1 = host.y + host.h / 2; }
    view.k = k;
    view.x = rw / 2 - ((x0 + x1) / 2) * k;
    view.y = top + availH / 2 - ((y0 + y1) / 2) * k;
    world.classList.add('glide');
    applyView();
    setTimeout(() => world.classList.remove('glide'), 320);
    return;
  }
  const k = clamp(Math.max(view.k, 0.8), 0.1, 2.2);
  view.k = k;
  view.x = rw / 2 - (host.x + host.w / 2) * k;
  view.y = rh / 2 - (host.y + host.h / 2) * k;
  world.classList.add('glide');
  applyView();
  setTimeout(() => world.classList.remove('glide'), 320);
}
const selectAndShow = (id, pop = false) => { selected = id; paint(); renderSide(); focusOn(id); if (pop && !presenting()) setTimeout(() => openNodeTip(id), 340); };

let holdUntil = 0;
function fit(e) {
  if (!graph) return;
  const r = canvas.getBoundingClientRect();
  if (!r.width) return;
  if (selected && Date.now() < holdUntil && !(e && e.type === 'click')) { focusOn(selected); return; }
  if (presenting() && selected && graph.byId.has(selected) && !(e && e.type === 'click')) { focusOn(selected); return; }
  const { w: rw, h: rh } = room();
  const pad = 60;
  // top down, fit the width and let the chart scroll downwards rather than shrinking it to nothing
  view.k = graph.vertical
    ? clamp(Math.min((rw - pad * 2) / graph.bounds.w, Math.max((rh - pad * 2) / graph.bounds.h, 0.55)), 0.25, 1.15)
    : clamp(Math.min((rw - pad * 2) / graph.bounds.w, (rh - pad * 2) / graph.bounds.h), 0.1, 1.15);
  const x0 = graph.bounds.x0 || 0, y0 = graph.bounds.y0 || 0;
  view.x = (rw - graph.bounds.w * view.k) / 2 - x0 * view.k;
  view.y = (rh - graph.bounds.h * view.k) / 2 - y0 * view.k;
  if (graph.vertical && graph.bounds.h * view.k > rh - pad * 2) view.y = pad - y0 * view.k;
  applyView();
}

function paintDir() {
  const b = $('#flow-orient');
  if (!b) return;
  b.classList.toggle('on', dir === 'tb');
  b.title = dir === 'tb' ? 'Chart runs top to bottom. Click for left to right.' : 'Chart runs left to right. Click for top to bottom.';
  $('#flow-orient-label').textContent = dir === 'tb' ? 'Top down' : 'Left to right';
}

// Gaps and gotchas written on the background, each placed where it is clear of boxes, labels and lines, with
// an arrow to what it is about. The chart's bounds grow to take them in.
function drawFlowNotes(an, labelRects) {
  const notes = collectNotes(an, graph.byId);
  if (!notes.length) return;
  const boxes = graph.nodes.filter((n) => !n.host).map((n) => ({ x0: n.x, y0: n.y, x1: n.x + n.w, y1: n.y + n.h }));
  const labels = [...labelRects, ...(showRings ? graph.rings.map(ringPlate) : [])];
  const points = [];
  $$('.edge-line', edgesEl).forEach((p) => { const L = p.getTotalLength(); for (let i = 1; i < 30; i++) points.push(p.getPointAtLength(L * i / 30)); });
  const frames = showRings ? graph.rings.map((r) => ({ x0: r.x, y0: r.y, x1: r.x + r.w, y1: r.y + r.h })) : [];
  // the link lines sampled closely, so a note's words can be kept clear of every one
  const wires = [];
  $$('.edge-line', edgesEl).forEach((p) => { const L = p.getTotalLength(), n = Math.ceil(L / 6); for (let i = 0; i <= n; i++) wires.push(p.getPointAtLength(L * i / n)); });
  // where a note's cards are on screen, so its tip can keep off them
  const cardRects = (ids) => ids.map((id) => nodesEl.querySelector(`.fnode[data-id="${CSS.escape(id)}"]`)?.getBoundingClientRect()).filter((b) => b && b.width);
  // where every link meets its boxes, so a crayon head lands clear of them by the same spacing the links keep
  const ports = [];
  $$('.edge-line', edgesEl).forEach((p) => { ports.push(p.getPointAtLength(0), p.getPointAtLength(p.getTotalLength())); });
  const area = drawNotes(nodesEl, notes, graph, { boxes, labels, points, frames, wires, ports, step: { base: PORT_STEP, grow: PORT_GROW, edge: PORT_EDGE } }, {
    enter: (note, el) => { if (pinnedNote()) return; paint({ ids: note.targets, note: note.id }); showNoteTip(note, el, cardRects(note.targets)); },
    leave: () => { if (pinnedNote()) return; hideNoteTip(); paint(); },
    click: (note, el) => {
      // a gotcha, gap or untapped note pins its tip open, with a box under it to write to Counsel
      if (pinnedNote()?.id === note.id) return;
      paint({ ids: note.targets, note: note.id });
      if (pinNoteTip(note, el, cardRects(note.targets), askCounsel, () => paint())) return;
      if (!note.targets[0]) return; hideNoteTip(); selectAndShow(note.targets[0]); if (el && matchMedia('(hover: none)').matches) setTimeout(() => showNoteTip(note, el, cardRects(note.targets)), 340); },
  });
  if (area) graph.bounds = { x0: area.x0 - 12, y0: area.y0 - 12, w: area.x1 - area.x0 + 24, h: area.y1 - area.y0 + 24 };
}

// Lay the chart out to suit the canvas. A long chart (many steps of flow) is held by its length when fitted, which
// leaves room across it: the cards that share a column (or, top down, a row) are spread into that room, up to
// the point where the chart would start to shrink to fit. So nothing sprawls one way while it crams the other.
let layoutAspect = 0;
function shapedLayout(src, vertical, grants) {
  const c = $('#flow-canvas');
  const ca = c && c.clientWidth && c.clientHeight ? c.clientWidth / c.clientHeight : 1.8;
  layoutAspect = ca;
  let g = layout(src, vertical, grants);
  for (const cg of [54, 68, 84, 100, 118]) {
    const t = layout(src, vertical, grants, cg), a = t.bounds.w / t.bounds.h;
    if (vertical ? a <= ca : a >= ca) g = t; else break;
  }
  return g;
}

// Every link routed: first a pass to see which links share a side of a box, then each its own point there, then
// every link's lanes, settled together (ports nudged, bends given their depths). Returns the plans by edge, and
// over: how much more room the bends in each crowded stretch of gap would need.
function routeAll() {
  const drawn = graph.edges.filter((e) => !e.internal);
  portRec = []; portMap = null; usedLanes = [];
  drawn.forEach((e) => edgeGeometry(graph.byId.get(e.from), graph.byId.get(e.to), e));
  const rec = portRec;
  portMap = assignPorts(rec); portRec = null;
  const plan = () => {
    // lanes are reserved at the ports first: every link's straight run out of its port and into its arrowhead is
    // taken before any lane is chosen, so no other link is routed along it
    usedLanes = [];
    const seed = [];
    for (const e of drawn) {
      const r = edgeGeometry(graph.byId.get(e.from), graph.byId.get(e.to), e);
      if (!r.legs) continue;
      const L = r.legs, n = L.length - 1, k = `${e.from}>${e.to}`;
      const lane = (pa, pb, c) => seed.push({ a0: Math.min(pa * r.dir, pb * r.dir), a1: Math.max(pa * r.dir, pb * r.dir), c, k });
      lane(r.S.p, L[1].p0, r.S.c); lane(L[n - 1].p1, r.E.p, r.E.c);
    }
    usedLanes = seed.slice();
    return new Map(drawn.map((e) => [e, edgeGeometry(graph.byId.get(e.from), graph.byId.get(e.to), e)]));
  };
  let plans = plan();
  // A link that has to go round a card heads for its lane, not for its other end. Where that puts a side's
  // points in the wrong order (two links to the same column would swap places straight out of the card), the
  // points are handed out again by the lane each link first turns to, and the lanes planned once more. (A lane
  // it holds straight out of its point says nothing about where it is going; a dead straight link keeps its place.)
  const toward = new Map();
  for (const [e, r] of plans) {
    if (!r.legs) continue;
    const k = `${e.from}>${e.to}`, L = r.legs, n = L.length - 1;
    const out = L.find((l) => Math.abs(l.c - L[0].c) > 0.5), into = L.findLast((l) => Math.abs(l.c - L[n].c) > 0.5);
    if (out) toward.set(`${k}|s`, out.c);
    if (into) toward.set(`${k}|e`, into.c);
  }
  const again = assignPorts(rec.map((q) => ({ ...q, other: toward.get(q.k) ?? q.other })));
  if ([...again].some(([k, v]) => Math.abs(v - portMap.get(k)) > 0.5)) { portMap = again; plans = plan(); }
  plans.over = settleRoutes([...plans.values()]);
  window.__loomRoutes = plans; // for tools/linelab: the plans behind the lines on screen
  return plans;
}
// The extra width each column gap wants, from the crowded stretches settleRoutes found (each at an along-flow position).
function gapWants(over) {
  const want = [];
  const spans = graph.layerSpan || [];
  for (const o of over) {
    const l = spans.findIndex((s, i) => i + 1 < spans.length && o.at >= s[1] - 1 && o.at <= spans[i + 1][0] + 1);
    if (l >= 0) want[l] = Math.max(want[l] || 0, (gapExtra[l] || 0) + Math.ceil(o.need));
  }
  return want;
}

// The description itself lives in the Reading strip above every view (reading.js).
// While another view is showing, a redraw waits until the Flow view opens (it is the costliest thing on the page).
let stale = false;
function render() {
  if (state.view !== 'flow') { stale = true; return; }
  stale = false;
  const an = state.analysis;
  $('#view-flow').classList.toggle('empty', !an);
  if (!an || !an.nodes?.length) {
    graph = null; nodesEl.replaceChildren(); edgesEl.innerHTML = '';
    $('#flow-title').textContent = an ? 'The analysis has no nodes yet' : 'No reading yet';
    renderSide(); return;
  }
  const grants = grantLinks(an.nodes);
  grantSig = grantKey(grants);
  hideNoteTip(); hideRingTip();
  const src = showNotes ? { ...an, nodes: (an.nodes || []).filter((n) => n?.type !== 'gap') } : an;
  // lay out, route every link, and where a gap between columns is too narrow for the bends that share it, widen
  // that gap and do it again (a few rounds at most)
  gapExtra = [];
  let plans;
  for (let round = 0; ; round++) {
    graph = shapedLayout(src, dir === 'tb', grants);
    plans = routeAll();
    const want = gapWants(plans.over);
    if (round >= 4 || !want.some((v, l) => v > (gapExtra[l] || 0) - 1)) break;
    want.forEach((v, l) => { gapExtra[l] = Math.max(gapExtra[l] || 0, v); });
  }
  graph.grants = grants;
  // which item each skill card comes from (for the details panel)
  graph.grantedFrom = new Map([...graph.grantOf].map(([id, g]) => [id, [g]]));
  paintDir();
  $('#flow-title').textContent = an.title || 'Build reading';

  const defs = Object.entries(EDGES).map(([k, v]) => `<marker id="arr-${k}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M1 1.500 9 5 1 8.500Z" fill="${v.color}"/></marker>`).join('');
  // a ring is a pane of glass: a tinted rim, a bright edge just inside it that fades down the pane, and a sheen across the top
  const glass = '<linearGradient id="ring-edge" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".42"/><stop offset=".35" stop-color="#fff" stop-opacity=".06"/><stop offset="1" stop-color="#fff" stop-opacity=".14"/></linearGradient>' +
    '<linearGradient id="ring-sheen" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".056"/><stop offset=".22" stop-color="#fff" stop-opacity="0"/></linearGradient>';
  let svg = `<defs>${defs}${glass}</defs>`;
  if (showRings) for (const r of graph.rings) {
    const box = (c, i = 0) => `<rect class="${c}" x="${r.x + i}" y="${r.y + i}" width="${r.w - 2 * i}" height="${r.h - 2 * i}" rx="${18 - i}"/>`;
    svg += `<g class="ring${r.auto ? ' auto' : ''}" data-group="${esc(r.id)}" style="--g:${esc(r.color)}">${box('ring-glow')}${box('ring-line')}${box('ring-sheen')}${box('ring-shine', 2.5)}</g>`;
  }
  const tagged = []; // edges with a label, placed once every line is drawn
  // every arrowhead goes on after every line, so no line (or its moving bands) ever runs over a head; each cap
  // is its own .edge group with the same ends, so it lights and dims with its link
  let caps = '';
  for (const e of graph.edges) {
    if (e.internal) continue;
    const g = { d: drawRoute(plans.get(e)) }, st = EDGES[e.kind];
    if (e.label) tagged.push({ e, color: st.color, i: tagged.length });
    // a grant is a bronze chain laid over the edge, whether Loom drew the edge or the analysis did
    const chain = e.grant ? `<path class="edge-chain" d="${g.d}"><title>${esc(`${graph.byId.get(e.from).label} grants ${e.grant}`)}</title></path>` : '';
    svg += `<g class="edge${e.grant ? ' is-grant' : ''}" data-from="${esc(e.from)}" data-to="${esc(e.to)}"${e.label ? ` data-tag="${tagged.length - 1}"` : ''} style="--ec:${st.color}"><path class="edge-glow" d="${g.d}" stroke="${st.color}"/><path class="edge-line" d="${g.d}" stroke="${st.color}" ${st.dash ? `stroke-dasharray="${st.dash}"` : ''}/>${chain}</g>`;
    caps += `<g class="edge edge-capg${e.grant ? ' is-grant' : ''}" data-from="${esc(e.from)}" data-to="${esc(e.to)}"><path class="edge-cap" d="${g.d}" marker-end="url(#arr-${e.kind})"/></g>`;
  }
  svg += `<g class="edge-caps">${caps}</g>`;
  edgesEl.innerHTML = svg;
  const labelRects = placeLabels(tagged);

  const ringLabels = showRings ? graph.rings.map((r) => h('button', {
    class: `fring-label no-codex${r.auto ? ' auto' : ''}`, dataset: { group: r.id },
    // never wider than the ring, so a long name cannot spill over the next group
    style: { left: `${r.x + 16}px`, top: `${r.y - 14}px`, maxWidth: `${Math.max(80, r.w - 32)}px`, '--g': r.color },
    'aria-label': (r.note ? `${r.label}: ${r.note}` : r.label) + (r.auto ? ' (grouped automatically)' : ''),
    onclick: (ev) => { ev.stopPropagation(); hideRingTip(); selected = selected === `group:${r.id}` ? null : `group:${r.id}`; paint(); renderSide(); if (selected) openGroupTip(r.id, ev.currentTarget); else unpinNoteTip(); },
    onmouseenter: (ev) => { paint(`group:${r.id}`); if (!pinnedNote()) showRingTip(r, ev.currentTarget); }, onmouseleave: () => { hideRingTip(); paint(); },
  }, r.label)) : [];

  nodesEl.replaceChildren(...ringLabels, ...graph.nodes.map((n) => {
    const t = TYPES[n.type];
    const sub = !!n.host;
    const el = h('button', {
      class: `fnode type-${n.type} conf-${n.confidence || 'solid'}${n.subs ? ' has-subs' : ''}${sub ? ' is-sub' : ''}${gemsOf(n).length ? ' has-gems' : ''}`, dataset: { id: n.id },
      style: { left: `${n.x}px`, top: `${n.y}px`, width: `${n.w}px`, height: `${n.h}px`, '--c': t.color },
      onclick: (ev) => {
        ev.stopPropagation(); selected = selected === n.id ? null : n.id; paint(); renderSide(); if (selected && (ev.detail === 0 || ev.pointerType === 'touch')) focusOn(selected);
        // a card opens the same pinned tip a gotcha does: what it is, and a box under it to ask Counsel about it
        if (selected && !presenting()) openNodeTip(n.id, ev.currentTarget); else unpinNoteTip();
      },
      onmouseenter: () => paint(n.id), onmouseleave: () => paint(n.host || undefined),
    },
      h('span', { class: 'fnode-head' },
        h('span', { class: 'fnode-icon', html: icon(n.type) }),
        h('span', { class: 'fnode-body' },
          h('span', { class: 'fnode-type' }, t.label, n.confidence === 'speculative' ? ' · unproven' : ''),
          h('span', { class: 'fnode-label' }, n.label || n.id),
          h('span', { class: 'fnode-sum' }, n.summary || ''))),
      // only the exception is tagged: a node that exists today and not in 1.0. "1.0" and "Both" said nothing.
      n.era === 'pre' && !sub ? h('span', { class: 'fnode-era era-pre' }, ERA.pre) : null,
      gemStrip(n, sub ? SUB_H : H),
      // what the item grants, stacked inside it: a strip, then the skill's own card (drawn separately, over
      // this space, so it can be hovered and selected on its own)
      ...(n.subs || []).flatMap((s) => [
        h('span', { class: 'fsub-strip', style: { top: `${s.stripY - n.y}px` } },
          h('span', { class: 'fsub-key' }, 'Grants skill'), s.grant.level ? h('span', { class: 'fsub-lvl' }, `level ${s.grant.level}`) : null),
      ]));
    el.style.setProperty('--c', t.color);
    el.style.setProperty('--head-h', `${sub ? SUB_H : H}px`);
    el.style.setProperty('--gems-h', `${gemH(n)}px`);
    return el;
  }));

  if (showNotes) drawFlowNotes(an, labelRects);

  const lines = Object.entries(EDGES).filter(([k]) => graph.edges.some((e) => e.kind === k || (k === 'grants' && e.grant))).map(([, v]) => `<span><i style="background:${v.color}"></i>${v.label}</span>`).join('');
  const noteKey = showNotes ? '<span class="key-note gap">gap</span><span class="key-note gotcha">1.0 gotcha</span><span class="key-note untapped">untapped</span>' : '';
  const legend = $('#flow-legend');
  legend.innerHTML = lines ? `<summary>Key</summary><div class="flow-legend-body">${lines}${noteKey}<span class="key-help">Wheel zooms · drag pans · keys: + − arrows 0</span></div>` : '';
  setLegend();
  // only a click on the Key counts as the player's choice; Present keeps its own (closed unless opened there)
  legend.ontoggle = () => {
    if (legend.open === (legend.dataset.want === '1')) return;
    legend.dataset[presenting() ? 'presentOpen' : 'userOpen'] = legend.open ? '1' : '0';
    legend.dataset.want = legend.open ? '1' : '0';
  };
  fitLabels();
  renderCaption();
  document.fonts?.ready.then(() => fitLabels());
  setTimeout(fitLabels, 700);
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
  // focusing a group lights its members and the links among them; focusing a node lights its neighbours;
  // a set of nodes (a note's targets, or an item from the Gear panel: { ids }) lights those nodes and the links
  // between them, as a group does
  const fSet = focus && typeof focus === 'object' ? new Set(focus.ids.filter((id) => graph.byId.has(id))) : null;
  // an item from the Gear panel brings the skill cards inside it
  if (fSet) graph.hostOf.forEach((host, id) => { if (fSet.has(host)) fSet.add(id); });
  const fGroup = typeof focus === 'string' && focus.startsWith('group:') ? graph.rings.find((r) => `group:${r.id}` === focus) : null;
  const inFocus = fGroup ? new Set(fGroup.members.map((n) => n.id)) : fSet;
  // a skill card inside an item (a granted skill) belongs to its group too: it never greys out while its item is lit
  if (fGroup) graph.hostOf.forEach((host, id) => { if (inFocus.has(host)) inFocus.add(id); });
  const near = new Set(inFocus || (focus ? [focus] : []));
  if (focus && !inFocus) graph.edges.forEach((e) => { if (e.from === focus) near.add(e.to); if (e.to === focus) near.add(e.from); });
  emit('flow-focus', inFocus ? [...inFocus] : focus ? [focus] : []);
  $$('.fnode', nodesEl).forEach((el) => {
    const n = graph.byId.get(el.dataset.id);
    el.classList.toggle('dim', !eraMatch(n) || (!!focus && !near.has(n.id)));
    el.classList.toggle('selected', n.id === selected);
  });
  $$('.edge', edgesEl).forEach((el) => {
    const a = graph.byId.get(el.dataset.from), b = graph.byId.get(el.dataset.to);
    const lit = fGroup ? inFocus.has(a.id) && inFocus.has(b.id)
      : fSet ? fSet.has(a.id) && fSet.has(b.id) // a note or a Gear item: only links among its own cards, never half-lit to a dimmed box
      : focus && (el.dataset.from === focus || el.dataset.to === focus);
    el.classList.toggle('lit', !!lit);
    el.classList.toggle('dim', !eraMatch(a) || !eraMatch(b) || (!!focus && !lit));
  });
  $$('.fnote', nodesEl).forEach((el) => {
    const ts = el.dataset.targets ? el.dataset.targets.split(' ') : [];
    // hovering a note lights that note alone: others on the same cards would muddle whose arrows are whose
    const other = !!focus && typeof focus === 'object' && focus.note && focus.note !== el.dataset.note;
    const dim = other || (!!focus && !ts.some((id) => near.has(id))) || (ts.length > 0 && !ts.some((id) => { const n = graph.byId.get(id); return n && eraMatch(n); }));
    el.classList.toggle('dim', dim);
    $$(`.fnote-arrow[data-note="${CSS.escape(el.dataset.note)}"]`, nodesEl).forEach((a) => a.classList.toggle('dim', dim));
  });
  const focusRing = fGroup || (typeof focus === 'string' && graph.groupOf.get(focus)) || null;
  $$('[data-group]', world).forEach((el) => {
    const r = graph.rings.find((g) => g.id === el.dataset.group);
    if (!r) return;
    el.classList.toggle('lit', !!focusRing && focusRing.id === r.id);
    el.classList.toggle('selected', selected === `group:${r.id}`);
    el.classList.toggle('dim', !r.members.some(eraMatch) || (!!focus && !(focusRing && focusRing.id === r.id) && !r.members.some((n) => near.has(n.id))));
  });
}

// Where the cards linked to a card are on screen: they light up with it, so its tip keeps off them where it can.
const linkedRects = (id) => [...new Set(graph.edges.flatMap((e) => (e.from === id ? [e.to] : e.to === id ? [e.from] : [])))]
  .map((o) => nodesEl.querySelector(`.fnode[data-id="${CSS.escape(o)}"]`)?.getBoundingClientRect()).filter((b) => b && b.width);
// A card as the pinned tip shows it: the item-tooltip card the details panel used to show, with the Codex art,
// what grants and supports it, what it says, its links (each opens that card) and the Scrapbook cards behind it.
function nodeCardHtml(n, extra = '') {
  const t = TYPES[n.type];
  const links = graph.edges.filter((e) => e.from === n.id || e.to === n.id).map((e) => {
    const other = graph.byId.get(e.from === n.id ? e.to : e.from);
    const out = e.from === n.id;
    const verb = `<span style="color:${EDGES[e.kind].color}">${esc(EDGES[e.kind].label)}</span>`;
    return `<div class="tip-link" data-go="${esc(other.id)}">${out ? `→ ${verb} ${esc(other.label)}` : `← ${esc(other.label)} ${verb}${e.kind === 'conflicts' ? ' with' : ''} this`}${e.label ? `<em> · ${esc(e.label)}</em>` : ''}</div>`;
  }).join('');
  const cards = (n.cards || []).map((id) => state.board.cards.find((c) => c.id === id)).filter(Boolean);
  const art = n.type === 'gap' ? [] : withArt(n);
  const worn = itemsForNode(n);
  const grantLines = [
    ...(graph.grants || []).filter((g) => g.item.id === n.id).map((g) => `Grants ${esc(g.grant.skill)}${g.grant.level ? ` (level ${g.grant.level})` : ''}${g.targets.length ? ` → ${g.targets.map((x) => esc(x.label)).join(', ')}` : ' · not in the chart'}`),
    ...(graph.grantedFrom?.get(n.id) || []).map((g) => `Granted by ${esc(g.entry.name)}: ${esc(g.grant.skill)}${g.grant.level ? ` (level ${g.grant.level})` : ''}`),
  ];
  const thumbs = cards.map((c) => c.type === 'note'
    ? `<button class="tip-card note" data-card="${c.id}" title="${esc(c.label || '')}"><span>${esc((c.label || c.text || 'Note').slice(0, 60))}</span></button>`
    : `<button class="tip-card" data-card="${c.id}"><img src="${esc(c.src)}" alt=""></button>`).join('');
  const detail = [].concat(n.detail || []).map((l) => String(l).trim()).filter(Boolean);
  return `
    <div class="tip" style="--c:${t.color}">
      <div class="tip-head">${art.length ? `<div class="side-art">${art.map((e) => `<a href="${esc(e.url)}" target="_blank" rel="noopener" data-codex="${esc(e.slug)}" class="kind-${e.kind}"><img src="${esc(e.icon)}" alt="${esc(e.name)}"></a>`).join('')}</div>` : ''}<div class="tip-name">${esc(n.label)}</div><div class="tip-kind">${t.label}</div></div>
      <div class="tip-meta">${n.era ? `<span class="era-${n.era}">${ERA[n.era] || esc(n.era)}</span>` : ''}<span>${esc(n.confidence || 'solid')}</span></div>
      ${extra}
      ${grantLines.length ? `<div class="tip-sep"></div>${grantLines.map((l) => `<div class="tip-line tip-grant">${l}</div>`).join('')}` : ''}
      ${gemsOf(n).length ? `<div class="tip-sep"></div><div class="tip-line tip-gems">Supported by ${gemsOf(n).map(esc).join(', ')}</div>` : ''}
      ${worn.length ? `<div class="tip-sep"></div>${worn.map((g) => `<div class="tip-line tip-worn">${g.planned ? 'Planned for' : 'Worn in'} ${esc(SLOT_LABEL.get(g.slot) || g.slot)}: ${esc(g.name)}${g.note ? ` · ${esc(g.note)}` : ''}</div>`).join('')}` : ''}
      ${n.summary ? `<div class="tip-sep"></div><div class="tip-sum">${esc(n.summary)}</div>` : ''}
      ${detail.length ? `<div class="tip-sep"></div>${detail.map((l) => `<div class="tip-line">${esc(l)}</div>`).join('')}` : ''}
      ${links ? `<div class="tip-sep"></div>${links}` : ''}
      ${ledger(n)}
      ${thumbs ? `<div class="tip-sep"></div><div class="tip-cards">${thumbs}</div>` : ''}
    </div>`;
}

// The same card for a group, as the details panel showed it.
function groupCardHtml(g) {
  const ids = new Set(g.members.map((m) => m.id));
  const live = graph.edges.filter((e) => !e.internal);
  const inner = live.filter((e) => ids.has(e.from) && ids.has(e.to)).length;
  const outs = live.filter((e) => ids.has(e.from) !== ids.has(e.to));
  const feeds = [...new Set(outs.filter((e) => ids.has(e.from)).map((e) => graph.byId.get(e.to).label))];
  const fedBy = [...new Set(outs.filter((e) => ids.has(e.to)).map((e) => graph.byId.get(e.from).label))];
  return `
    <div class="tip" style="--c:${esc(g.color)}">
      <div class="tip-head"><div class="tip-name">${esc(g.label)}</div><div class="tip-kind">${g.auto ? 'Group · found automatically' : 'Group'}</div></div>
      ${g.note ? `<div class="tip-sep"></div><div class="tip-sum">${esc(g.note)}</div>` : ''}
      <div class="tip-sep"></div>
      ${g.members.map((m) => `<div class="tip-link" data-go="${esc(m.id)}"><span style="color:${TYPES[m.type].color}">${esc(TYPES[m.type].label)}</span> ${esc(m.label)}</div>`).join('')}
      <div class="tip-sep"></div>
      <div class="tip-line">${inner} links inside, ${outs.length} out of the group</div>
      ${fedBy.length ? `<div class="tip-line">Fed by: ${fedBy.map(esc).join(', ')}</div>` : ''}
      ${feeds.length ? `<div class="tip-line">Feeds: ${feeds.map(esc).join(', ')}</div>` : ''}
    </div>`;
}

// A Gear panel item: its card on the chart (with the item's slot and notes in it), or, with no card yet, a card
// of its own from the Codex.
function gearCardHtml(item, n) {
  const where = `<div class="tip-sep"></div><div class="tip-line tip-worn">${item.planned ? 'Planned for' : 'Worn in'} ${esc(SLOT_LABEL.get(item.slot) || item.slot)}${item.note ? ` · ${esc(item.note)}` : ''}</div>`;
  if (n) return nodeCardHtml(n, n.label && n.label !== item.name ? `<div class="tip-line dim">On the chart as ${esc(n.label)}</div>` : '');
  const e = codexByName(item.name);
  const grants = e ? grantsOf(e) : [];
  return `
    <div class="tip" style="--c:${TYPES.gear.color}">
      <div class="tip-head">${e?.icon ? `<div class="side-art"><a href="${esc(e.url)}" target="_blank" rel="noopener" data-codex="${esc(e.slug)}" class="kind-${e.kind}"><img src="${esc(e.icon)}" alt="${esc(e.name)}"></a></div>` : ''}<div class="tip-name">${esc(item.name)}</div><div class="tip-kind">Gear</div></div>
      ${where}
      ${grants.length ? `<div class="tip-sep"></div>${grants.map((g) => `<div class="tip-line tip-grant">Grants ${esc(g.skill)}${g.level ? ` (level ${g.level})` : ''}</div>`).join('')}` : ''}
      <div class="tip-sep"></div><div class="tip-line dim">Not on the Flow chart yet</div>
    </div>`;
}

// What the links inside a pinned card do: a link opens that card's pop-up, a thumbnail its Scrapbook card.
function wireCardTip() {
  const tip = document.querySelector('.fnote-tip.pinned');
  if (!tip) return;
  tip.querySelectorAll('[data-go]').forEach((el) => { keyRow(el); el.onclick = (e) => { e.preventDefault(); selectAndShow(el.dataset.go, true); }; });
  tip.querySelectorAll('[data-card]').forEach((el) => { el.onclick = () => { unpinNoteTip(); setView('board'); emit('focus-card', el.dataset.card); }; });
}

// Open a card's pinned tip beside it (el: its box on the chart, found if not given). Shut with its close button or
// Escape, the card lets go too (a click elsewhere leaves that to what was clicked).
function openNodeTip(id, el) {
  const n = graph?.byId.get(id);
  el ||= nodesEl.querySelector(`.fnode[data-id="${CSS.escape(id)}"]`);
  if (!n || !el) return;
  if (selected !== id) { selected = id; paint(); renderSide(); }
  pinCardTip({ id: `node:${id}`, kind: 'card', title: n.label || n.id, html: nodeCardHtml(n) }, el, linkedRects(id), (text) => askAbout(id, text),
    (how) => { if (how === 'close' && selected === id) { selected = null; paint(); renderSide(); } });
  wireCardTip();
}

// A group's pinned tip, opened from its label (el; found if not given) and kept off the group itself.
function openGroupTip(rid, el) {
  const r = graph?.rings.find((g) => g.id === rid);
  el ||= nodesEl.querySelector(`.fring-label[data-group="${CSS.escape(rid)}"]`);
  if (!r || !el) return;
  if (selected !== `group:${rid}`) { selected = `group:${rid}`; paint(); renderSide(); }
  const ring = edgesEl.querySelector(`g.ring[data-group="${CSS.escape(rid)}"] .ring-line`)?.getBoundingClientRect();
  pinCardTip({ id: `group:${rid}`, kind: 'card', title: r.label, html: groupCardHtml(r) }, el, ring ? [ring] : [],
    (text) => askAbout({ id: `group:${rid}`, label: r.label, note: r.note || '', members: r.members.map((m) => m.id) }, text),
    (how) => { if (how === 'close' && selected === `group:${rid}`) { selected = null; paint(); renderSide(); } });
  wireCardTip();
}

function openGearTip({ id, el }) {
  const item = (state.board?.gear || []).find((g) => g.id === id);
  if (!item?.name || !el?.isConnected) return;
  // already open: a second click puts the cursor back in its box
  if (pinnedNote()?.id === `gear:${id}`) { document.querySelector('.fnote-tip.pinned textarea')?.focus({ preventScroll: true }); return; }
  const n = graph && nodesForItem(item).map((x) => graph.byId.get(x.id)).find(Boolean);
  const note = { id: `gear:${id}`, kind: 'card', title: item.name, node: n?.id, html: gearCardHtml(item, n) };
  // its card on the chart is selected and lit, and the tip keeps off it and its links where it can
  // (an item with no card leaves nothing selected, so the chart does not point at something else)
  if (selected !== (note.node || null)) { selected = note.node || null; paint(); renderSide(); }
  // and off the Gear panel itself, so the other items stay in reach
  const avoid = [el.closest('#gear-panel')?.getBoundingClientRect(),
    ...(note.node ? [nodesEl.querySelector(`.fnode[data-id="${CSS.escape(note.node)}"]`)?.getBoundingClientRect(), ...linkedRects(note.node)] : [])].filter((b) => b && b.width);
  pinCardTip(note, el, avoid, (text) => askAbout(`gear:${id}`, text),
    (how) => { if (how === 'close' && note.node && selected === note.node) { selected = null; paint(); renderSide(); } });
  wireCardTip();
}

// Present's caption plate: the selected card's name, what it says in full, and what it links to, in type a
// stream can carry. Hidden with nothing selected.
function renderCaption() {
  const cap = $('#present-caption');
  if (!cap) return;
  const n = presenting() && selected && graph?.byId.get(selected);
  cap.hidden = !n;
  if (!n) { cap.innerHTML = ''; return; }
  const name = (id) => esc(graph.byId.get(id)?.label || id);
  const live = graph.edges.filter((e) => !e.internal);
  const ins = [...new Set(live.filter((e) => e.to === n.id).map((e) => e.from))];
  const outs = [...new Set(live.filter((e) => e.from === n.id).map((e) => e.to))];
  const detail = (n.detail || []).map((l) => String(l).trim()).filter(Boolean).map((l) => (/[.!?:;…]$/.test(l) ? l : l + '.')).join(' ');
  const more = detail && detail.length > 240 ? detail.slice(0, 237).replace(/s+S*$/, '') + '…' : detail;
  const order = stepOrder(), at = order.indexOf(n.id);
  cap.innerHTML = `<div class="cap-type" style="--c:${TYPES[n.type].color}">${esc(TYPES[n.type].label)}${n.era ? ` · ${esc(ERA[n.era] || n.era)}` : ''}${at >= 0 ? `<span class="cap-step">${at + 1} / ${order.length}</span>` : ''}</div>
    <div class="cap-name">${esc(n.label)}</div>${n.summary ? `<p class="cap-sum">${esc(n.summary)}</p>` : ''}${more ? `<p class="cap-more">${esc(more)}</p>` : ''}
    ${ins.length ? `<div class="cap-links"><b>From</b> ${ins.slice(0, 5).map(name).join(' · ')}</div>` : ''}${outs.length ? `<div class="cap-links"><b>Into</b> ${outs.slice(0, 5).map(name).join(' · ')}</div>` : ''}`;
}

// The order Present steps through with the arrow keys: along the flow, then across it.
function stepOrder() {
  if (!graph) return [];
  const along = graph.vertical ? (n) => [n.y, n.x] : (n) => [n.x, n.y];
  return graph.nodes.filter((n) => n.type !== 'gap').map((n) => { const b = n.host ? graph.byId.get(n.host) || n : n; return { id: n.id, k: along(b), sub: n.host ? 1 : 0, y: n.y }; })
    .sort((a, b) => a.k[0] - b.k[0] || a.k[1] - b.k[1] || a.sub - b.sub || a.y - b.y).map((o) => o.id);
}

function renderSide() {
  renderCaption();
  const an = state.analysis;
  if (state.view === 'flow') {
    const want = selected && !selected.startsWith('group:') ? `#flow?node=${encodeURIComponent(selected)}` : '#flow';
    if (location.hash !== want) history.replaceState(null, '', want);
  }
  if (!an) { side.innerHTML = '<div class="side-empty"><h3>What you get</h3><p>Claude reads every card in the Scrapbook, works out what feeds what, and draws it here: gear and passives on the left, skills in the middle, payoffs on the right.</p><p>Gaps, 1.0 changes and next steps appear in this panel.</p></div>'; return; }
  const sec = (title, items, fn) => (items?.length ? `<section class="side-sec"><h3>${title}</h3>${items.map(fn).join('')}</section>` : '');
  const groupItem = (r) => `<div class="side-item group-item" data-group-go="${esc(r.id)}" style="--g:${esc(r.color)}"><b>${esc(r.label)}</b>${r.auto ? ' <span class="impact">auto</span>' : ''}<p>${esc(r.members.map((m) => m.label).join(' · '))}</p></div>`;
  const SEV_RANK = { wreck: 0, dent: 1, rough: 2 };
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const pastDue = (s) => { const m = String(s).match(/\bbefore (\d{1,2}) (jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*/i); if (!m) return false; const now = new Date(); const d = new Date(now.getFullYear(), MONTHS.indexOf(m[2].toLowerCase()), +m[1]); return now >= d && now - d < 180 * 864e5; };
  const NOW_FIRST = (s) => (pastDue(s) ? -1 : /\b(before (launch|1\.0)|today|now|this week|in 0\.5|pre-1\.0|while (you )?can)\b/i.test(String(s)) ? 1 : 0);
  const open = (an.gotchas || []).map((g, i) => ({ g, i })).filter(({ g }) => !settled(g.status))
    .sort((a, b) => (SEV_RANK[String(a.g.severity).toLowerCase()] ?? 3) - (SEV_RANK[String(b.g.severity).toLowerCase()] ?? 3));
  const plan = open.length || an.next?.length ? `<section class="side-sec launch"><h3>First things to do</h3>${open.slice(0, 4).map(({ g }) =>
    `<div class="side-item launch-item sev-${esc(String(g.severity || 'rough').toLowerCase())}"${g.nodes?.length ? ` data-go="${esc(g.nodes[0])}"` : ''}><b><span class="launch-sev">${esc(g.severity || 'rough')}</span> ${esc(g.title)}</b>${g.confirm ? `<p><em>Check:</em> ${esc(forPlayer(g.confirm))}</p>` : ''}${g.workaround ? `<p><em>If it goes wrong:</em> ${esc(forPlayer(g.workaround))}</p>` : ''}</div>`).join('')}${[...(an.next || [])].sort((a, b) => NOW_FIRST(b) - NOW_FIRST(a)).slice(0, open.length ? 2 : 4).map((s) => `<div class="side-item step"><span>→</span><p>${esc(s)}</p></div>`).join('')}</section>` : '';
  side.innerHTML = plan +
    (showRings ? sec('Groups', graph?.rings, groupItem) : '') +
    sec('Tree keywords to aim for', an.keywords, (k) => `<div class="side-item kw prio-${esc(k.priority || 'strong')}"><button class="kw-word" data-kw="${esc(k.keyword)}" title="Find this on the passive tree">${esc(k.keyword)}</button> <span class="impact">${esc(k.priority || 'strong')}</span>${k.era && k.era !== 'both' ? ` <span class="impact era-${esc(k.era)}">${ERA[k.era] || esc(k.era)}</span>` : ''}${k.verified === false ? ' <span class="impact">unverified</span>' : ''}<p>${esc(k.why || '')}</p>${k.nodes?.length ? `<p class="kw-nodes">${k.nodes.map(esc).join(' · ')}</p>` : ''}</div>`) +
    sec('Skip these', an.avoid, (k) => `<div class="side-item avoid"><b>${esc(k.keyword)}</b><p>${esc(k.why || '')}</p></div>`) +
    // a loose end opens in the Reading strip, where Counsel can be asked about it
    sec('Gaps', an.gaps, (g) => `<div class="side-item sev-${esc(g.severity || 'medium')}${settled(g.status) ? ' settled' : ''}" data-loose="gaps" title="Open in the Reading strip"><b>${esc(g.title)}</b>${g.status && g.status !== 'open' ? ` <span class="impact">${esc(g.status)}</span>` : ''}<p>${esc(g.detail || '')}</p></div>`) +
    sec('Suggestions', an.suggestions, (u) => `<div class="side-item suggestion-item${settled(u.status) ? ' settled' : ''}" data-loose="suggestions" title="Open in the Reading strip to add it or not"><b>${esc(u.title)}</b>${u.value ? ` <span class="impact">${esc(u.value)} value</span>` : ''}${u.status && u.status !== 'open' ? ` <span class="impact">${esc(u.status === 'declined' ? 'not now' : u.status)}</span>` : ''}<p>${esc(u.detail || '')}</p></div>`) +
    sec('Untapped', an.untapped, (u) => `<div class="side-item untapped-item${settled(u.status) ? ' settled' : ''}" data-loose="untapped" title="Open in the Reading strip"><b>${esc(u.title)}</b>${u.value ? ` <span class="impact">${esc(u.value)} value</span>` : ''}${u.status && u.status !== 'open' ? ` <span class="impact">${esc(u.status)}</span>` : ''}<p>${esc(u.detail || '')}</p></div>`) +
    sec('What 1.0 changes', an.changes, (c) => `<div class="side-item"><b>${esc(c.title)}</b> <span class="impact impact-${esc(c.impact || 'unknown')}">${esc(c.impact || 'unknown')}</span>${c.confidence && c.confidence !== 'solid' ? ` <span class="impact">${esc(c.confidence)}</span>` : ''}<p>${esc(c.detail || '')}</p></div>`) +
    sec('Next steps', an.next, (s, i) => `<div class="side-item step"><span>${i + 1}</span><p>${esc(s)}</p></div>`) +
    sec(state.agent?.agent === 'paste' ? 'Questions for you' : `${state.agent?.labels?.[state.agent?.agent]?.label || 'Claude'} needs from you`, an.questions, (q) => `<div class="side-item ask"><p>${esc(q)}</p></div>`) +
    `<div class="side-foot">${an.at ? `Read ${new Date(an.at).toLocaleString()} · ` : ''}Click a card or a group's label for its details and to ask Counsel</div>`;
  $$('[data-group-go]', side).forEach((el) => { el.onclick = () => openGroupTip(el.dataset.groupGo); keyRow(el); });
  $$('.launch [data-go]', side).forEach((el) => { el.onclick = () => selectAndShow(el.dataset.go, true); keyRow(el); });
  $$('[data-loose]', side).forEach((el) => { el.onclick = () => showLooseEnds(el.dataset.loose); keyRow(el); });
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
  const touches = new Map(); let pinch = null;
  const pinchState = () => { const [a, b] = [...touches.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 }; };
  canvas.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') { touches.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (touches.size === 2) { pinch = { ...pinchState(), k: view.k, vx: view.x, vy: view.y }; drag = null; } } }, true);
  canvas.addEventListener('pointermove', (e) => {
    if (!touches.has(e.pointerId)) return;
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (!pinch || touches.size !== 2) return;
    const r = canvas.getBoundingClientRect(), now = pinchState();
    const k = clamp(pinch.k * now.d / (pinch.d || 1), 0.1, 2.2);
    const ox = pinch.cx - r.left, oy = pinch.cy - r.top;
    view.k = k;
    view.x = (now.cx - r.left) - ((ox - pinch.vx) / pinch.k) * k;
    view.y = (now.cy - r.top) - ((oy - pinch.vy) / pinch.k) * k;
    applyView();
  }, true);
  const lift = (e) => { touches.delete(e.pointerId); if (touches.size < 2) pinch = null; };
  canvas.addEventListener('pointerup', lift, true);
  canvas.addEventListener('pointercancel', lift, true);
  canvas.style.touchAction = 'none';
  canvas.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.fnode, .fnote, .fring-label, .flow-progress, .flow-legend')) return;
    drag = { x: e.clientX - view.x, y: e.clientY - view.y, moved: false };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => { if (!drag || pinch) return; drag.moved = true; view.x = e.clientX - drag.x; view.y = e.clientY - drag.y; applyView(); });
  canvas.addEventListener('pointerup', () => { if (drag && !drag.moved && selected) { selected = null; paint(); renderSide(); } drag = null; });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = canvas.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
    const line = e.deltaMode === 1, notch = line || (Math.abs(e.deltaY) >= 50 && Number.isInteger(e.deltaY) && !e.deltaX);
    if (!e.ctrlKey && (e.shiftKey || e.deltaX || !notch)) {
      // a trackpad's scroll (or shift+wheel) moves the chart
      const dx = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX, dy = e.shiftKey && !e.deltaX ? 0 : e.deltaY;
      view.x -= dx * (line ? 16 : 1); view.y -= dy * (line ? 16 : 1); applyView(); return;
    }
    const k = clamp(view.k * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), 0.1, 2.2);
    view.x = px - ((px - view.x) / view.k) * k; view.y = py - ((py - view.y) / view.k) * k; view.k = k;
    applyView();
  }, { passive: false });

  canvas.tabIndex = 0;
  canvas.addEventListener('scroll', () => { canvas.scrollLeft = 0; canvas.scrollTop = 0; });
  canvas.addEventListener('focusin', (e) => {
    const el = e.target.closest?.('.fnode, .fring-label');
    if (!el || !graph) return;
    canvas.scrollLeft = 0; canvas.scrollTop = 0;
    const r = canvas.getBoundingClientRect(), b = el.getBoundingClientRect();
    if (b.left < r.left + 20 || b.right > r.right - 20 || b.top < r.top + 20 || b.bottom > r.bottom - 20) {
      const k = view.k, n = el.dataset.id ? graph.byId.get(el.dataset.id) : graph.rings.find((g) => g.id === el.dataset.group);
      if (n) { const w = n.w || 0, hh = n.h || 0; view.x = r.width / 2 - (n.x + w / 2) * k; view.y = r.height / 2 - (n.y + Math.min(hh, r.height / k) / 2) * k; applyView(); }
    }
  });
  canvas.setAttribute('aria-label', 'Build chart. Plus and minus zoom, arrow keys pan, 0 fits, Escape clears the selection.');
  canvas.addEventListener('keydown', (e) => {
    if (e.target.closest('input, textarea, select') || e.ctrlKey || e.metaKey || e.altKey) return;
    const r = canvas.getBoundingClientRect();
    const zoom = (f) => { const k = clamp(view.k * f, 0.1, 2.2), cx = r.width / 2, cy = r.height / 2; view.x = cx - ((cx - view.x) / view.k) * k; view.y = cy - ((cy - view.y) / view.k) * k; view.k = k; applyView(); };
    const step = 80;
    const keys = {
      '+': () => zoom(1.2), '=': () => zoom(1.2), '-': () => zoom(1 / 1.2), '_': () => zoom(1 / 1.2), '0': fit,
      ArrowLeft: () => { view.x += step; applyView(); }, ArrowRight: () => { view.x -= step; applyView(); },
      ArrowUp: () => { view.y += step; applyView(); }, ArrowDown: () => { view.y -= step; applyView(); },
      Escape: () => { if (!selected) return false; selected = null; paint(); renderSide(); },
    };
    const fn = keys[e.key];
    if (fn && fn() !== false) e.preventDefault();
  });
  $('#flow-fit').onclick = fit;
  const zoomBy = (f) => { const r = canvas.getBoundingClientRect(), cx = r.width / 2, cy = r.height / 2, k = clamp(view.k * f, 0.1, 2.2); view.x = cx - ((cx - view.x) / view.k) * k; view.y = cy - ((cy - view.y) / view.k) * k; view.k = k; applyView(); };
  $('#flow-zoom-in').onclick = () => zoomBy(1.3);
  $('#flow-zoom-out').onclick = () => zoomBy(1 / 1.3);
  // Present: everything but the chart goes away and the page goes full screen; Escape or the button brings it back
  const present = (on) => {
    document.body.classList.toggle('presenting', on);
    if (on && !document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
    if (!on && document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    setLegend();
    renderCaption();
    const title = $('#present-title');
    if (title) title.textContent = on ? (state.board?.name || 'Build') : '';
    requestAnimationFrame(() => requestAnimationFrame(() => { fitLabels(); if (on && selected) focusOn(selected); else fit(); }));
  };
  $('#flow-present').onclick = () => present(true);
  // Export: the whole chart at full detail, whatever the zoom, without a selection's dimming
  const exp = $('#flow-export');
  exp.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-export]');
    if (!b) return;
    exp.open = false;
    if (!graph) { toast('Nothing to export yet: run Analyse first'); return; }
    toast('Exporting the chart…');
    const keep = selected; selected = null; paint();
    try { await exportChart(b.dataset.export, world, graph.bounds, state.board?.name || 'Build'); toast(b.dataset.export === 'svg' ? 'Chart saved as a drawing (SVG)' : 'Chart saved as a picture (PNG)'); }
    catch (err) { toast(`Could not export: ${err?.message || err}`, 'bad'); }
    finally { selected = keep; paint(); }
  });
  document.addEventListener('pointerdown', (e) => { if (exp.open && !e.target.closest('#flow-export')) exp.open = false; });
  exp.addEventListener('keydown', (e) => { if (e.key === 'Escape' && exp.open) { e.stopPropagation(); exp.open = false; exp.querySelector('summary').focus(); } });
  $('#present-exit').onclick = () => present(false);
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && document.body.classList.contains('presenting')) present(false); });
  document.addEventListener('keydown', (e) => {
    if (!presenting() || e.target.closest?.('input, textarea, select') || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape') { e.preventDefault(); if (selected) { selected = null; paint(); renderSide(); } present(false); return; }
    // left and right walk the chart card by card, with the caption; Home goes back to the whole chart
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft' || e.key === 'PageDown' || e.key === 'PageUp') {
      const order = stepOrder();
      if (!order.length) return;
      e.preventDefault(); e.stopPropagation();
      const at = order.indexOf(selected), fwd = e.key === 'ArrowRight' || e.key === 'PageDown';
      const next = at < 0 ? order[fwd ? 0 : order.length - 1] : order[clamp(at + (fwd ? 1 : -1), 0, order.length - 1)];
      selected = next; paint(); renderSide(); focusOn(next);
    } else if (e.key === 'Home') { e.preventDefault(); e.stopPropagation(); selected = null; paint(); renderSide(); fit(); }
  }, true);
  $('#flow-orient').onclick = () => {
    dir = dir === 'tb' ? 'lr' : 'tb';
    localStorage.setItem('loom.flow.dir', dir);
    render();
  };
  paintDir();
  const ringBtn = $('#flow-rings');
  const paintRings = () => { ringBtn.classList.toggle('on', showRings); ringBtn.title = showRings ? 'Rings drawn round grouped concepts. Click to hide.' : 'Click to ring grouped concepts.'; };
  ringBtn.onclick = () => {
    showRings = !showRings;
    localStorage.setItem('loom.flow.rings', showRings ? 'on' : 'off');
    if (selected?.startsWith('group:')) selected = null;
    paintRings(); render();
  };
  paintRings();
  const noteBtn = $('#flow-notes');
  const paintNotes = () => { noteBtn.classList.toggle('on', showNotes); noteBtn.title = showNotes ? 'Gaps, gotchas and untapped resources written on the chart. Click to hide.' : 'Click to write gaps, gotchas and untapped resources on the chart.'; };
  noteBtn.onclick = () => { showNotes = !showNotes; localStorage.setItem('loom.flow.notes', showNotes ? 'on' : 'off'); paintNotes(); render(); };
  paintNotes();
  // the details panel (groups, keywords, the selected node) can be put away to give the chart the room
  const sideBtn = $('#flow-details');
  const showSide = (on) => {
    side.hidden = !on;
    sideBtn.classList.toggle('on', on);
    sideBtn.title = on ? 'Hide the details panel' : 'Show groups, keywords and the selected node';
    localStorage.setItem('loom.flow.side', on ? 'on' : 'off');
    window.dispatchEvent(new Event('resize'));
  };
  sideBtn.onclick = () => showSide(side.hidden);
  showSide(localStorage.getItem('loom.flow.side') ? localStorage.getItem('loom.flow.side') !== 'off' : innerWidth > 640); // a phone starts with the chart alone
  $$('#flow-era button').forEach((b) => { b.onclick = () => { era = b.dataset.era; $$('#flow-era button').forEach((x) => x.classList.toggle('on', x === b)); paint(); }; });
  $('#flow-stop').onclick = () => api('/api/stop', { method: 'POST' }).catch((e) => toast(e.message, 'bad'));

  on('analysis', () => { selected = null; render(); });
  // the Gear panel: hovering an item lights its nodes; clicking its icon selects the first one
  on('gear-open', openGearTip);
  on('gear-hover', (ids) => paint(ids?.length ? { ids } : undefined));
  on('flow-select', (id) => {
    if (!graph?.byId.has(id)) {
      // a gap or a renamed node: say so, and keep the address in step with what is on screen
      if (graph) { toast(`“${id}” is not a card on this chart`); history.replaceState(null, '', selected ? `#flow?node=${encodeURIComponent(selected)}` : '#flow'); }
      return;
    }
    holdUntil = Date.now() + 2500; selectAndShow(id);
  });
  on('board', () => { if (selected && graph?.byId.has(selected)) renderSide(); });
  // the Codex decides which items grant which skills: redraw if that changed, otherwise just refresh the art
  on('codex-loaded', () => {
    if (state.analysis?.nodes?.length && grantKey(grantLinks(state.analysis.nodes)) !== grantSig) { const keep = selected; render(); selected = keep; paint(); }
    else paintArt();
    if (selected) renderSide();
  });
  on('run', showRun);
  on('view', (v) => { if (v === 'flow') requestAnimationFrame(() => { if (stale) { render(); return; } fitLabels(); fit(); }); });
  window.addEventListener('resize', () => { if (state.view === 'flow') fit(); });
  // panels opening or closing beside the chart change its room without a window resize: refit then too
  let lastW = 0, lastH = 0;
  new ResizeObserver(([en]) => {
    const { width, height } = en.contentRect;
    if (!width || (Math.abs(width - lastW) < 2 && Math.abs(height - lastH) < 2)) return;
    lastW = width; lastH = height;
    // a big change of shape lays the chart out again (gaps follow the canvas); otherwise just refit
    if (graph && layoutAspect && Math.abs(width / height - layoutAspect) / layoutAspect > 0.2) render(); else fit();
  }).observe(canvas);
  applyView();
}
