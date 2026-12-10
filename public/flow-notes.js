// Flow notes: gaps and gotchas written on the chart's background in red crayon, no box, with a hand-drawn
// curved arrow to each thing they are about. Hovering the short note shows the full analysis.
// Sources: nodes of type "gap" (taken out of the chart and turned into notes), analysis.gaps[] and the
// unsettled analysis.gotchas[]. A gap or gotcha names its nodes in "nodes": [ids]; without that, the nodes
// whose names appear in its text are used.
import { esc, forPlayer, settled } from './core.js';

const NS = 'http://www.w3.org/2000/svg';
const LINE = 21, CH = 9.2, WRAP = 22; // line height, rough glyph width and wrap length of the hand
const MIN_ARROW = 80; // a note sits at least this far from each card it points at (and a fork branch is at least this long), so no arrow is a stub

// A loose end whose status says it is settled ("safe", "cleared", "resolved", "used") needs no crayon.
export { settled };

// What Counsel found when asked about it, last in the card.
const found = (x) => (x?.resolution?.summary ? [['Counsel found', x.resolution.summary]] : []);

// One loose end (kind gotcha, gap or untapped; i its place in the reading's list) as the card its note shows:
// the same card wherever it opens, on the chart or from the Reading panel's Ask Counsel.
export function looseNote(kind, i, x) {
  const base = { id: `${kind}:${i}`, kind, title: x.title, status: x.status };
  if (kind === 'gotcha') return { ...base, severity: x.severity, rows: [['Why', x.why], ['Confirm', forPlayer(x.confirm)], ['If it goes wrong', forPlayer(x.workaround)], ['Knock-on', x.knockOn], ...found(x)].filter(([, t]) => t) };
  if (kind === 'untapped') return { ...base, severity: x.value, rows: [['', x.detail], ...(Array.isArray(x.ideas) ? x.ideas : []).slice(0, 4).map((t, k) => [k ? '' : 'Ways to spend it', t]), ...found(x)].filter(([, t]) => t) };
  if (kind === 'suggestion') return { ...base, severity: x.value, rows: [['', x.detail], ...found(x)].filter(([, t]) => t) };
  return { ...base, severity: x.severity, status: undefined, rows: [['', x.detail], ...found(x)].filter(([, t]) => t) };
}

// Every note the analysis holds, with what it points at.
export function collectNotes(an, byId) {
  const nodes = [...byId.values()];
  const find = (text) => {
    const t = ` ${text.toLowerCase()} `;
    const hits = [];
    for (const n of nodes) {
      const names = [n.label, ...String(n.label).split(/\s*[+,·/]\s*|\s+and\s+/)].map((s) => s.trim().toLowerCase()).filter((s) => s.length >= 4);
      const at = Math.min(...names.map((s) => t.indexOf(s)).filter((i) => i >= 0));
      if (Number.isFinite(at)) hits.push({ id: n.id, at });
    }
    return hits.sort((a, b) => a.at - b.at).map((h) => h.id);
  };
  const ids = (given, text) => [...new Set((given?.length ? given : find(text)).filter((id) => byId.has(id)))].slice(0, 3);
  const notes = [];
  for (const n of an.nodes || []) {
    if (n?.type !== 'gap') continue;
    const near = (an.edges || []).flatMap((e) => (e.from === n.id ? [e.to] : e.to === n.id ? [e.from] : []));
    notes.push({
      id: `node:${n.id}`, kind: 'gap', title: n.label, era: n.era,
      rows: [n.summary, ...(n.detail || [])].filter(Boolean).map((t) => ['', t]),
      targets: ids(near, `${n.label} ${n.summary || ''}`),
    });
  }
  for (const [i, g] of (an.gaps || []).entries()) {
    if (settled(g.status)) continue;
    // a gap that restates a gap node ("Spirit" and the "Spirit budget" node) adds to that note, not a second one
    const key = String(g.title).toLowerCase();
    const same = notes.find((n) => n.id.startsWith('node:') && (n.title.toLowerCase().includes(key) || key.includes(n.title.toLowerCase())));
    if (same) {
      // only add what the note does not already say (the two often share a sentence)
      const said = same.rows.map(([, t]) => String(t).toLowerCase());
      const fresh = String(g.detail || '').split(/(?<=[.!?])\s+/).filter((s) => s.trim() && !said.some((t) => t.includes(s.trim().toLowerCase().slice(0, 40))));
      if (fresh.length) same.rows.push(['', fresh.join(' ')]);
      same.targets = ids([...(g.nodes || []), ...same.targets], '');
      continue;
    }
    notes.push({ ...looseNote('gap', i, g), targets: ids(g.nodes, `${g.title} ${g.detail || ''}`) });
  }
  for (const [i, g] of (an.gotchas || []).entries()) {
    if (settled(g.status)) continue;
    notes.push({ ...looseNote('gotcha', i, g), targets: ids(g.nodes, `${g.title} ${g.why || ''} ${g.workaround || ''}`) });
  }
  // what the build has but never spends, in gold: an opportunity, not a fault
  for (const [i, u] of (an.untapped || []).entries()) {
    if (settled(u.status)) continue;
    notes.push({ ...looseNote('untapped', i, u), targets: ids(u.nodes, `${u.title} ${u.detail || ''}`) });
  }
  return notes;
}

// Break a title into a few short hand-written lines.
function wrap(text) {
  const words = String(text).split(/\s+/);
  const lines = [''];
  for (const w of words) {
    const cur = lines[lines.length - 1];
    if (cur && (cur + ' ' + w).length > WRAP) lines.push(w); else lines[lines.length - 1] = cur ? `${cur} ${w}` : w;
  }
  if (lines.length > 3) { lines.length = 3; lines[2] = lines[2].replace(/\s*\S*$/, '') + '…'; }
  return lines;
}

let mctx;
const measure = (text, bold) => {
  mctx ||= document.createElement('canvas').getContext('2d');
  mctx.font = `${bold ? 700 : 400} 17.5px "Segoe Print", "Bradley Hand", "Chalkboard SE", "Comic Sans MS", cursive`;
  return mctx.measureText(text).width || text.length * CH;
};
const overlap = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
const inside = (p, r, m = 0) => p.x > r.x0 - m && p.x < r.x1 + m && p.y > r.y0 - m && p.y < r.y1 + m;

// The middle of the side of box r that faces p, pushed out by gap: arrows arrive square on a side, not a corner.
// Where heads already meet a box: the link lines' ends, then each crayon head as it is drawn. A new head keeps
// clear of those on its side by the links' own spacing, which widens the more heads that side carries.
let landed = [], spacing = { base: 14, grow: 6, edge: 12 };
const HEAD_ROOM = 34;
function spaced(along, lo, hi, taken) {
  if (!taken.length) return along;
  // a crayon head is ~30 wide with its wings, so it never sits nearer than HEAD_ROOM to another while the side has room
  const n = taken.length + 1, step = Math.min(Math.max(HEAD_ROOM, spacing.base + spacing.grow * (n - 2)), (hi - lo - 2 * spacing.edge) / (n - 1));
  const ok = (v) => v >= lo + spacing.edge && v <= hi - spacing.edge && taken.every((t) => Math.abs(v - t) >= step - 0.5);
  if (ok(along)) return along;
  // the nearest free spot either side of the heads already there; null if the side is full
  const tries = taken.flatMap((t) => [t - step, t + step]).filter(ok).sort((a, b) => Math.abs(a - along) - Math.abs(b - along));
  return tries[0] ?? null;
}
// The point on the side of r facing p. A side already full of heads hands over to the next side round, towards p,
// so a head goes where there is room rather than squeezing in; if both are full it lands where it wanted.
function attach(r, p, gap = 7) {
  const cx = (r.x0 + r.x1) / 2, cy = (r.y0 + r.y1) / 2, w = r.x1 - r.x0, h = r.y1 - r.y0;
  const dx = p.x - cx, dy = p.y - cy;
  const across = () => { // left or right side
    const x = dx > 0 ? r.x1 : r.x0, on = landed.filter((q) => Math.abs(q.x - x) <= gap + 2 && q.y > r.y0 && q.y < r.y1).map((q) => q.y);
    const want = cy + Math.max(-h / 4, Math.min(h / 4, dy * 0.15)), y = spaced(want, r.y0, r.y1, on);
    return { x: dx > 0 ? x + gap : x - gap, y: y ?? want, full: y === null };
  };
  const down = () => { // top or bottom side
    const y = dy > 0 ? r.y1 : r.y0, on = landed.filter((q) => Math.abs(q.y - y) <= gap + 2 && q.x > r.x0 && q.x < r.x1).map((q) => q.x);
    const want = cx + Math.max(-w / 4, Math.min(w / 4, dx * 0.15)), x = spaced(want, r.x0, r.x1, on);
    return { x: x ?? want, y: dy > 0 ? y + gap : y - gap, full: x === null };
  };
  const [first, next] = Math.abs(dx) / w > Math.abs(dy) / h ? [across, down] : [down, across];
  const a = first();
  if (!a.full) return a;
  const b = next();
  return b.full ? a : b;
}
const quad = (a, c, b, t) => ({ x: (1 - t) * (1 - t) * a.x + 2 * (1 - t) * t * c.x + t * t * b.x, y: (1 - t) * (1 - t) * a.y + 2 * (1 - t) * t * c.y + t * t * b.y });
// A stroke is [from, control, to, head] (a quadratic), or [from, control, to, head, control2] (a cubic, for swooping branches).
const at = ([a, c, b, , c2], t) => {
  if (!c2) return quad(a, c, b, t);
  const s = 1 - t;
  return { x: s * s * s * a.x + 3 * s * s * t * c.x + 3 * s * t * t * c2.x + t * t * t * b.x, y: s * s * s * a.y + 3 * s * s * t * c.y + 3 * s * t * t * c2.y + t * t * t * b.y };
};
// Where a stroke ends and which way it is heading there.
const endHeading = ([, c, b, , c2]) => { const q = c2 || c, l = Math.hypot(b.x - q.x, b.y - q.y) || 1; return { p: b, u: { x: (b.x - q.x) / l, y: (b.y - q.y) / l } }; };
const strokeLen = ([a, c, b, , c2]) => c2 ? Math.hypot(c.x - a.x, c.y - a.y) + Math.hypot(c2.x - c.x, c2.y - c.y) + Math.hypot(b.x - c2.x, b.y - c2.y) : Math.hypot(c.x - a.x, c.y - a.y) + Math.hypot(b.x - c.x, b.y - c.y);
// Only the rects that come within m of the line p-q, or of a stroke's hull (a curve stays inside its control points):
// a check then looks at the few boxes nearby, not every one on the chart.
const nearBox = (rects, p, q, m) => {
  const x0 = Math.min(p.x, q.x) - m, x1 = Math.max(p.x, q.x) + m, y0 = Math.min(p.y, q.y) - m, y1 = Math.max(p.y, q.y) + m;
  return rects.filter((o) => o.x0 < x1 && o.x1 > x0 && o.y0 < y1 && o.y1 > y0);
};
const nearCurve = (rects, [a, c, b, , c2], m) => {
  const xs = [a.x, c.x, b.x, ...(c2 ? [c2.x] : [])], ys = [a.y, c.y, b.y, ...(c2 ? [c2.y] : [])];
  return nearBox(rects, { x: Math.min(...xs), y: Math.min(...ys) }, { x: Math.max(...xs), y: Math.max(...ys) }, m);
};
// The outward direction of the side of box r that point p (just off it) faces.
const side = (r, p) => p.x >= r.x1 ? { x: 1, y: 0 } : p.x <= r.x0 ? { x: -1, y: 0 } : p.y >= r.y1 ? { x: 0, y: 1 } : { x: 0, y: -1 };
// Points bucketed on a coarse grid, so "is anything near here" looks at a few cells, not every point on the chart.
class PtGrid {
  constructor(pts = [], cell = 24) { this.cell = cell; this.m = new Map(); for (const p of pts) this.add(p); }
  key(i, j) { return i * 100003 + j; }
  add(p) { const k = this.key(Math.floor(p.x / this.cell), Math.floor(p.y / this.cell)); let b = this.m.get(k); if (!b) this.m.set(k, (b = [])); b.push(p); }
  // every point inside the rect, handed to fn; fn returning true stops the walk
  each(x0, y0, x1, y1, fn) {
    const c = this.cell;
    for (let i = Math.floor(x0 / c); i <= Math.floor(x1 / c); i++) for (let j = Math.floor(y0 / c); j <= Math.floor(y1 / c); j++) {
      const b = this.m.get(this.key(i, j));
      if (b) for (const p of b) if (p.x > x0 && p.x < x1 && p.y > y0 && p.y < y1 && fn(p)) return true;
    }
    return false;
  }
  near(p, d) { return this.each(p.x - d, p.y - d, p.x + d, p.y + d, () => true); }
  count(r, m = 0) { let n = 0; this.each(r.x0 - m, r.y0 - m, r.x1 + m, r.y1 + m, () => { n++; }); return n; }
}
const asGrid = (g) => (g instanceof PtGrid ? g : new PtGrid(g));

// A bowed stroke from a to end on box t that comes in square to the side it lands on (the head then points straight in).
const land = (a, cp, end, t, l) => { const n = side(t, end), k = Math.min(l * 0.35, 50); return [a, cp, end, true, { x: end.x + n.x * k, y: end.y + n.y * k }, n]; };

// A way from a to b that keeps clear of every rect in obst: A* on a coarse grid (a little dearer near link lines),
// pulled taut by line of sight, then drawn as straight runs joined by rounded corners. Returns strokes or null.
const CELL = 12, CLEAR = 10;
function route(a, b, obst, linePts) {
  const pad = 260;
  const X0 = Math.min(a.x, b.x) - pad, Y0 = Math.min(a.y, b.y) - pad;
  const W = Math.ceil((Math.max(a.x, b.x) + pad - X0) / CELL) + 1, H = Math.ceil((Math.max(a.y, b.y) + pad - Y0) / CELL) + 1;
  const blocked = new Uint8Array(W * H), extra = new Float32Array(W * H);
  const clampX = (v) => Math.max(0, Math.min(W - 1, v)), clampY = (v) => Math.max(0, Math.min(H - 1, v));
  for (const o of obst) {
    const i0 = clampX(Math.floor((o.x0 - CLEAR - X0) / CELL)), i1 = clampX(Math.ceil((o.x1 + CLEAR - X0) / CELL));
    const j0 = clampY(Math.floor((o.y0 - CLEAR - Y0) / CELL)), j1 = clampY(Math.ceil((o.y1 + CLEAR - Y0) / CELL));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = X0 + i * CELL, y = Y0 + j * CELL;
      if (x > o.x0 - CLEAR && x < o.x1 + CLEAR && y > o.y0 - CLEAR && y < o.y1 + CLEAR) blocked[j * W + i] = 1;
    }
  }
  linePts.each(X0, Y0, X0 + W * CELL, Y0 + H * CELL, (p) => {
    const i = Math.round((p.x - X0) / CELL), j = Math.round((p.y - Y0) / CELL);
    if (i >= 0 && i < W && j >= 0 && j < H) extra[j * W + i] = 1.2;
  });
  const cellOf = (p) => clampY(Math.round((p.y - Y0) / CELL)) * W + clampX(Math.round((p.x - X0) / CELL));
  const si = cellOf(a), ti = cellOf(b);
  for (const c of [si, ti]) { // the ends sit just off a box edge: free the cells right round them
    const ci = c % W, cj = (c / W) | 0;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const i = ci + di, j = cj + dj;
      if (i >= 0 && i < W && j >= 0 && j < H) blocked[j * W + i] = 0;
    }
  }
  const g = new Float32Array(W * H).fill(Infinity), from = new Int32Array(W * H).fill(-1);
  const ti_i = ti % W, ti_j = (ti / W) | 0;
  const hfun = (c) => { const dx = Math.abs(c % W - ti_i), dy = Math.abs(((c / W) | 0) - ti_j); return Math.max(dx, dy) + 0.414 * Math.min(dx, dy); };
  // a binary heap in two flat arrays (priority, cell): no little arrays made and thrown away per step
  let hf = new Float64Array(256), hc = new Int32Array(256), hn = 0;
  const push = (f, c) => {
    if (hn === hf.length) { const f2 = new Float64Array(hn * 2), c2 = new Int32Array(hn * 2); f2.set(hf); c2.set(hc); hf = f2; hc = c2; }
    let k = hn++;
    while (k) { const p = (k - 1) >> 1; if (hf[p] <= f) break; hf[k] = hf[p]; hc[k] = hc[p]; k = p; }
    hf[k] = f; hc[k] = c;
  };
  let popF = 0;
  const pop = () => {
    const top = hc[0]; popF = hf[0];
    const f = hf[--hn], c = hc[hn];
    let k = 0;
    for (;;) { const l = 2 * k + 1, r = l + 1; let m = l; if (l >= hn) break; if (r < hn && hf[r] < hf[l]) m = r; if (hf[m] >= f) break; hf[k] = hf[m]; hc[k] = hc[m]; k = m; }
    hf[k] = f; hc[k] = c;
    return top;
  };
  push(hfun(si), si);
  g[si] = 0;
  let found = false;
  while (hn) {
    const c = pop(), f = popF;
    if (c === ti) { found = true; break; }
    if (f - hfun(c) > g[c] + 1e-6) continue;
    const ci = c % W, cj = (c / W) | 0;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (!di && !dj) continue;
      const i = ci + di, j = cj + dj;
      if (i < 0 || i >= W || j < 0 || j >= H) continue;
      const n = j * W + i;
      if (blocked[n]) continue;
      if (di && dj && (blocked[cj * W + i] || blocked[j * W + ci])) continue; // no squeezing past a corner
      const ng = g[c] + (di && dj ? 1.414 : 1) * (1 + extra[n]);
      if (ng < g[n]) { g[n] = ng; from[n] = c; push(ng + hfun(n), n); }
    }
  }
  if (!found) return null;
  const cells = [];
  for (let c = ti; c !== -1; c = from[c]) cells.push({ x: X0 + (c % W) * CELL, y: Y0 + ((c / W) | 0) * CELL });
  cells.reverse();
  cells[0] = a; cells[cells.length - 1] = b;
  // pull the path taut: skip ahead to the furthest point still in clear sight
  const clearRun = (p, q) => {
    const near = nearBox(obst, p, q, CLEAR);
    if (!near.length) return true;
    const n = Math.max(2, Math.ceil(Math.hypot(q.x - p.x, q.y - p.y) / 5));
    for (let k = 1; k < n; k++) {
      const s = { x: p.x + (q.x - p.x) * k / n, y: p.y + (q.y - p.y) * k / n };
      if (near.some((o) => inside(s, o, CLEAR - 3))) return false;
    }
    return true;
  };
  const pts = [cells[0]];
  for (let i = 0; i < cells.length - 1;) {
    let j = cells.length - 1;
    while (j > i + 1 && !clearRun(cells[i], cells[j])) j--;
    pts.push(cells[j]); i = j;
  }
  return { ...roundPoly(pts), pts };
}

// A polyline as straight runs joined by rounded corners: each corner is a curve tangent to both runs, so there
// is never a kink. Near-duplicate points are dropped first; a corner gets at most half of each run beside it.
function roundPoly(raw) {
  const pts = raw.filter((p, i) => !i || Math.hypot(p.x - raw[i - 1].x, p.y - raw[i - 1].y) > 1);
  const strokes = [];
  const lerp = (p, q, d) => { const l = Math.hypot(q.x - p.x, q.y - p.y) || 1; return { x: p.x + (q.x - p.x) * d / l, y: p.y + (q.y - p.y) * d / l }; };
  const mid = (p, q) => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
  let cur = pts[0];
  for (let k = 1; k < pts.length - 1; k++) {
    // (the last corner may use the whole of the last leg: still arriving square, but not snapped round in half a short run)
    const lastLeg = k === pts.length - 2;
    const p = pts[k], rIn = Math.min(36, Math.hypot(p.x - pts[k - 1].x, p.y - pts[k - 1].y) / 2), rOut = Math.min(36, Math.hypot(pts[k + 1].x - p.x, pts[k + 1].y - p.y) / (lastLeg ? 1 : 2));
    const inPt = lerp(p, pts[k - 1], rIn), outPt = lerp(p, pts[k + 1], rOut);
    if (Math.hypot(inPt.x - cur.x, inPt.y - cur.y) > 1) strokes.push([cur, mid(cur, inPt), inPt, false]);
    strokes.push([inPt, p, outPt, false]);
    cur = outPt;
  }
  const last = pts[pts.length - 1];
  if (!strokes.length || Math.hypot(last.x - cur.x, last.y - cur.y) > 1) strokes.push([cur, mid(cur, last), last, false]);
  const len = pts.slice(1).reduce((s, p, i) => s + Math.hypot(p.x - pts[i].x, p.y - pts[i].y), 0);
  return { strokes, len };
}

// The arrow from a note as one hand-drawn tree: a trunk from the note to a fork in clear space, then a branch to
// each target. One target is a single bowed stroke. Returns the strokes, how many sample points land on
// other boxes, and the total length, so placement can pick the cleanest spot for the note.
function planArrow(r, targets, boxes, linePts, avoid = [], labels = []) {
  const nc = { x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2 };
  const own = new Set(targets.map((t) => `${t.x0},${t.y0}`));
  const others = boxes.filter((b) => !own.has(`${b.x0},${b.y0}`));
  // landing on another box counts in full; running along a link line counts too, a little less
  const cross = (pts) => pts.reduce((s, p) => s + (others.some((b) => inside(p, b, 3)) ? 1 : labels.some((l) => inside(p, l, 2)) ? 0.8 : linePts.near(p, 9) ? 0.35 : 0), 0);
  const sample = (a, c, b) => Array.from({ length: 12 }, (_, i) => quad(a, c, b, (i + 1) / 13));
  if (targets.length === 1) {
    const end = attach(targets[0], nc);
    const start = attach(r, end, 4);
    const dx = end.x - start.x, dy = end.y - start.y, len = Math.hypot(dx, dy) || 1;
    let best = null;
    for (const side of [1, -1, 0.4, -0.4]) { // bow either way, and gently; keep the one that crosses least
      const bow = side * Math.min(60, len * 0.3);
      const cp = { x: (start.x + end.x) / 2 - (dy / len) * bow, y: (start.y + end.y) / 2 + (dx / len) * bow };
      const s = land(start, cp, end, targets[0], len);
      const c = cross(Array.from({ length: 12 }, (_, i) => at(s, (i + 1) / 13)));
      if (!best || c < best.cross) best = { cross: c, strokes: [s], len };
    }
    return settle(best, r, targets, boxes, linePts, [...avoid, ...labels]);
  }
  const aim0 = targets.map((t) => attach(t, nc));
  const aim = { x: aim0.reduce((s, e) => s + e.x, 0) / aim0.length, y: aim0.reduce((s, e) => s + e.y, 0) / aim0.length };
  const start = attach(r, aim, 4);
  let best = null;
  for (const f of [0.25, 0.4, 0.55, 0.7, 0.85]) {
    for (const off of [0, 45, -45, 90, -90]) {
      const dx = aim.x - start.x, dy = aim.y - start.y, len = Math.hypot(dx, dy) || 1;
      const fork = { x: start.x + dx * f - (dy / len) * off, y: start.y + dy * f + (dx / len) * off };
      if (others.some((b) => inside(fork, b, 10))) continue;
      const tdx = fork.x - start.x, tdy = fork.y - start.y, tl = Math.hypot(tdx, tdy) || 1;
      const tcp = { x: (start.x + fork.x) / 2 - (tdy / tl) * tl * 0.12, y: (start.y + fork.y) / 2 + (tdx / tl) * tl * 0.12 };
      // the trunk's heading as it reaches the fork: every branch sets off that way, so the fork reads as one stroke splitting
      const ux0 = fork.x - tcp.x, uy0 = fork.y - tcp.y, ul = Math.hypot(ux0, uy0) || 1, u = { x: ux0 / ul, y: uy0 / ul };
      const strokes = [[start, tcp, fork, false]];
      let c = cross(sample(start, tcp, fork)), total = tl, back = 0, bend = 0;
      for (const t of targets) {
        const end = attach(t, fork);
        const bl = Math.hypot(end.x - fork.x, end.y - fork.y) || 1;
        const turn = ((end.x - fork.x) * u.x + (end.y - fork.y) * u.y) / bl;
        if (turn < 0) back += 1; // doubling back on the trunk reads badly
        if (bl < MIN_ARROW) back += 3; // a stub of a branch reads as a tick, not an arrow
        bend += Math.max(0, 0.5 - turn); // a hard turn off the fork reads as a kink; the swoop needs room
        // sweep out along the trunk's heading, then come in square to the side it lands on
        const n = side(t, end);
        if (u.x * -n.x + u.y * -n.y < -0.3) back += 1; // it lands against the trunk's heading: a U-turn into the card
        // a branch heading off sideways sweeps out less, so it turns without curling into a loop
        const k1 = Math.min(bl * 0.5, 120) * Math.max(0.3, Math.min(1, 0.35 + turn * 0.65)), k2 = Math.min(bl * 0.35, 60);
        const c1 = { x: fork.x + u.x * k1, y: fork.y + u.y * k1 }, c2 = { x: end.x + n.x * k2, y: end.y + n.y * k2 };
        const s = [fork, c1, end, true, c2, n];
        strokes.push(s);
        c += cross(Array.from({ length: 12 }, (_, i) => at(s, (i + 1) / 13))); total += bl;
      }
      // measured on the strokes as they will be drawn (squared into their cards), a fork that wrenches a branch round loses
      // (only for a fork that could still win: measuring is the costly part)
      let score = c * 100 + back * 200 + bend * 120 + total * 0.1;
      if (best && score >= best.score) continue;
      score += bends([strokes[0], ...strokes.slice(1).flatMap((q) => square(q, false, null))]) * 150;
      if (!best || score < best.score) best = { score, cross: c + back * 2, strokes, len: total, back };
    }
  }
  // when the targets lie on different sides, no fork reads well: fan out instead, one bowed stroke from the note to each
  const fan = { strokes: [], len: 0, cross: 0 };
  for (const t of targets) {
    const end = attach(t, nc), st = attach(r, end, 4);
    const dx = end.x - st.x, dy = end.y - st.y, l = Math.hypot(dx, dy) || 1;
    let pick = null;
    for (const sgn of [1, -1, 0.4, -0.4]) {
      const bow = sgn * Math.min(60, l * 0.3);
      const cp = { x: (st.x + end.x) / 2 - (dy / l) * bow, y: (st.y + end.y) / 2 + (dx / l) * bow };
      const s = land(st, cp, end, t, l);
      const c = cross(Array.from({ length: 12 }, (_, i) => at(s, (i + 1) / 13)));
      if (!pick || c < pick.c) pick = { c, s };
    }
    fan.strokes.push(pick.s); fan.len += l; fan.cross += pick.c;
  }
  const fanScore = fan.cross * 100 + fan.len * 0.1 + 60; // a fork is tidier when it fits, so a fan starts a little behind
  if (!best || fanScore < best.score) best = fan;
  if (!best) return { cross: 99, strokes: [], len: 1e4 };
  const got = settle(best, r, targets, boxes, linePts, [...avoid, ...labels]);
  // a fork that only kinks once it is drawn (a branch wrenched off the trunk) loses to the fan when the fan runs cleaner
  if (best === fan || !got.kinks) return got;
  const alt = settle(fan, r, targets, boxes, linePts, [...avoid, ...labels]);
  return alt.cross < got.cross ? alt : got;
}

// A stroke with a head ends in a straight run along the side's normal, and the curve before it is already heading
// that way, so the arrow meets the card at a right angle however it bowed on the way. Done before the strokes are
// checked against the boxes, so what is drawn is what was checked.
function square(s, fromNote, shape) {
  const [a, c, b, head, , nrm] = s;
  if (!head || !nrm) return [s];
  const sl = strokeLen(s), run = Math.min(24, sl * 0.5), b2 = { x: b.x + nrm.x * run, y: b.y + nrm.y * run };
  // how far the start stands out from the side, and how far it sits along it
  const along = (b2.x - a.x) * nrm.x + (b2.y - a.y) * nrm.y, dt = { x: b2.x - a.x - nrm.x * along, y: b2.y - a.y - nrm.y * along };
  const room = Math.max(0, -along), side = Math.hypot(dt.x, dt.y);
  // the pull into the straight run is long enough that the turn is spread along the curve, never snapped round
  // under the head; a start level with the side swoops a little past it and comes back in, a J rather than a kink
  const k = Math.max(14, Math.min(80, Math.max(room * 0.55, side * 0.4)));
  // straight from the note, the curve sets off along the side and turns once (a quarter-ellipse, not an S);
  // a fork's branch keeps the trunk's heading, so the split still reads as one stroke
  // (nearly in line already: head straight at the landing and bend once, or a small sideways step becomes an S)
  let c1;
  // (shape picks one on purpose: 'aim', 'side', or 'bow' to keep the planned bow)
  const pick = shape || (side < room * 0.5 ? 'aim' : 'side');
  if (fromNote && pick !== 'bow') c1 = pick === 'aim' ? { x: a.x + (b2.x - a.x) * 0.35, y: a.y + (b2.y - a.y) * 0.35 } : { x: a.x + dt.x * 0.5, y: a.y + dt.y * 0.5 };
  else if (fromNote) c1 = c;
  else {
    // a branch whose card lies well off the trunk's heading follows it only briefly, or it curls back on itself
    const hx = c.x - a.x, hy = c.y - a.y, vx = b2.x - a.x, vy = b2.y - a.y, cos = (hx * vx + hy * vy) / ((Math.hypot(hx, hy) * Math.hypot(vx, vy)) || 1);
    // (but not so briefly that it snaps round at the fork: at least 30 along the trunk's heading where there is that much)
    const hl = Math.hypot(hx, hy) || 1, f = Math.min(1, Math.max(0.3, 30 / hl));
    c1 = cos < 0.35 ? { x: a.x + hx * f, y: a.y + hy * f } : c;
  }
  return [[a, c1, b2, false, { x: b2.x + nrm.x * k, y: b2.y + nrm.y * k }], [b2, { x: (b2.x + b.x) / 2, y: (b2.y + b.y) / 2 }, b, true, null, nrm]];
}

// Keep every stroke of a plan off the boxes: a stroke that would touch any box but the one it points at, or
// another note, is routed round instead. cross then counts only what could not be avoided, plus link-line hugging.
function settle(plan, r, targets, boxes, linePts, avoid) {
  const key = (b) => `${b.x0},${b.y0}`;
  const strokes = [];
  let len = 0, hits = 0;
  // the heading the drawn trunk arrives at the fork with: a routed trunk can come in from another side than planned,
  // and a branch that still set off the planned way would snap round right at the fork
  let arrive = null;
  for (let s of plan.strokes) {
    if (arrive && s[4] && Math.hypot(s[0].x - arrive.p.x, s[0].y - arrive.p.y) < 0.6) {
      const L = Math.hypot(s[1].x - s[0].x, s[1].y - s[0].y);
      s = [s[0], { x: s[0].x + arrive.u.x * L, y: s[0].y + arrive.u.y * L }, ...s.slice(2)];
    }
    const [a, c, b, head] = s;
    const dest = head ? targets.find((t) => inside(b, t, 12)) : null;
    const obst = [...(dest ? boxes.filter((x) => key(x) !== key(dest)) : boxes), ...avoid, r];
    const sl = strokeLen(s);
    const n = Math.max(8, Math.ceil(sl / 5)); // close enough not to step over a corner
    const fromNote = !plan.strokes.some((q) => !q[3]); // no trunk: every stroke leaves the note itself
    // the preferred curve first; if it runs into something, the other shapes, and only then a route round
    const hitsOf = (parts) => parts.reduce((h, q) => { const near = nearCurve(obst, q, 4); if (!near.length) return h; for (let i = 0; i < n; i++) { const p = at(q, (i + 1) / (n + 1)); if (near.some((o) => inside(p, o, 4))) h++; } return h; }, 0);
    let bad = 0, ok = null;
    for (const shape of fromNote ? [null, 'aim', 'side', 'bow'] : [null]) {
      const parts = square(s, fromNote, shape), h = hitsOf(parts);
      if (!h) { ok = parts; break; }
      if (shape === null) bad = h;
    }
    if (ok) { strokes.push(...ok); len += sl; if (!head) arrive = endHeading(ok[ok.length - 1]); continue; }
    // a routed branch still sets off along the trunk's heading for a moment, so the fork keeps its swoop
    let lead = null;
    if (s[4]) {
      const ul = Math.hypot(c.x - a.x, c.y - a.y) || 1, d = Math.min(28, ul);
      const p = { x: a.x + (c.x - a.x) / ul * d, y: a.y + (c.y - a.y) / ul * d };
      if (!obst.some((o) => inside(p, o, CLEAR))) lead = p;
    }
    // and comes in square: route to a point straight out from the side, then run straight in
    const nrm = s[5];
    // (40 out gives the turn into the last stretch room to be round; nearer in only when something is in the way)
    // and, when the middle of the side is crowded, somewhere else along the same side
    const spots = [];
    if (nrm) {
      const tx = -nrm.y, ty = nrm.x; // along the side
      const half = dest ? (tx ? (dest.x1 - dest.x0) : (dest.y1 - dest.y0)) / 2 - 16 : 0;
      // a full-length approach anywhere along the side beats a stub in the middle of it
      for (const dd of [40, 30, 20, 12]) for (const off of [0, 30, -30, 60, -60, 90, -90]) {
        if (Math.abs(off) > half && off) continue;
        const e = { x: b.x + tx * off, y: b.y + ty * off };
        if (dest && (tx ? (e.x < dest.x0 + 12 || e.x > dest.x1 - 12) : (e.y < dest.y0 + 12 || e.y > dest.y1 - 12))) continue;
        const p = { x: e.x + nrm.x * dd, y: e.y + nrm.y * dd };
        if (!obst.some((o) => inside(p, o, CLEAR))) spots.push({ pre: p, end: e });
      }
    }
    // a route that reaches the point off the side from nearer the card than the point itself has to climb out and
    // drop back in, a hook just before the head: try the next point off the side, and keep the first if all hook
    const hooks = (rt, sp) => { const q = rt.pts[rt.pts.length - 2]; return !!q && (q.x - sp.end.x) * nrm.x + (q.y - sp.end.y) * nrm.y < ((sp.pre.x - sp.end.x) * nrm.x + (sp.pre.y - sp.end.y) * nrm.y) - 8; };
    // (a route that fails searches its whole field, so the first failure ends the hunt: the way out is shut)
    let pre = null, end = b, rt = null, first = null;
    for (const sp of spots.slice(0, 5)) {
      const r1 = route(lead || a, sp.pre, dest ? [...obst, dest] : obst, linePts);
      if (!r1) break;
      first ||= { sp, r1 };
      if (!hooks(r1, sp)) { pre = sp.pre; end = sp.end; rt = r1; break; }
    }
    if (!rt && first) { pre = first.sp.pre; end = first.sp.end; rt = first.r1; }
    const usePre = !!pre;
    // heading for a point off the side, the route keeps off the target too, so it cannot hug its edge or cut across it
    const goal = usePre ? pre : b, rObst = usePre && dest ? [...obst, dest] : obst;
    if (!rt) rt = route(lead || a, goal, rObst, linePts);
    // a lead that the route then turns back on would put a hairpin by the fork: go without it
    if (rt && lead && rt.pts.length > 1) {
      const u = { x: lead.x - a.x, y: lead.y - a.y }, v = { x: rt.pts[1].x - lead.x, y: rt.pts[1].y - lead.y };
      if ((u.x * v.x + u.y * v.y) / ((Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y)) || 1) < 0) { const alt = route(a, goal, rObst, linePts); if (alt) { rt = alt; lead = null; } }
    }
    if (!rt) { strokes.push(s); hits += bad; len += sl; if (!head) arrive = endHeading(s); continue; }
    // start, lead, route, the point off the side and the landing as one line, every corner rounded the same way
    // pull the whole line taut once more, so corners close together (where the lead meets the route, or the route
    // meets the point off the side) merge into one turn instead of a little step
    const ends = [a, goal];
    const sees = (p, q) => { const near = nearBox(rObst, p, q, CLEAR); if (!near.length) return true; const m = Math.max(2, Math.ceil(Math.hypot(q.x - p.x, q.y - p.y) / 5)); for (let i = 1; i < m; i++) { const t = { x: p.x + (q.x - p.x) * i / m, y: p.y + (q.y - p.y) * i / m }; if (ends.some((e) => Math.hypot(t.x - e.x, t.y - e.y) < 14)) continue; if (near.some((o) => inside(t, o, CLEAR - 3))) return false; } return true; };
    const raw = [...(lead ? [a] : []), ...rt.pts], taut = [raw[0]];
    for (let i = 0; i < raw.length - 1;) { let j = raw.length - 1; while (j > i + 1 && !sees(raw[i], raw[j])) j--; taut.push(raw[j]); i = j; }
    // pulled past, the lead can leave the branch setting off at an angle to the trunk: then it goes back in
    if (lead && taut[1] !== lead) {
      const u = { x: lead.x - a.x, y: lead.y - a.y }, v = { x: taut[1].x - a.x, y: taut[1].y - a.y };
      if ((u.x * v.x + u.y * v.y) / ((Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y)) || 1) < Math.cos(25 * Math.PI / 180)) taut.splice(1, 0, lead);
    }
    const line = roundPoly([...taut, ...(usePre ? [end] : [])]);
    if (head) { const last = line.strokes[line.strokes.length - 1]; last[3] = true; last[5] = nrm; }
    strokes.push(...line.strokes); len += line.len;
    if (!head) arrive = endHeading(strokes[strokes.length - 1]);
  }
  let near = 0;
  for (const s of strokes) for (let i = 1; i < 8; i++) {
    const p = at(s, i / 8);
    if (linePts.near(p, 9)) near++;
  }
  // routed strokes have corners: a few turns cost a little, so a clean bow wins when there is one
  const turns = strokes.length - plan.strokes.length;
  const kinks = bends(strokes);
  return { cross: hits * 3 + near * 0.35 + (plan.back || 0) * 2 + kinks * 6, strokes, len: len + turns * 25, kinks };
}

// How many sharp bends the drawn line has: turning more than 26 degrees within about 5 units either side, along
// each stroke and across the joins where one stroke carries on from another (a fork's branches from its trunk).
// A placement whose arrow kinks or hooks then loses to one whose arrow runs smooth.
function bends(strokes) {
  const runs = strokes.map((s) => {
    const n = Math.max(4, Math.ceil(strokeLen(s) / 1.5)), pts = [];
    for (let i = 0; i <= n; i++) pts.push(at(s, i / n));
    return pts;
  });
  const out = [];
  runs.forEach((pts, i) => {
    const from = runs.find((q, j) => j !== i && Math.hypot(q[q.length - 1].x - pts[0].x, q[q.length - 1].y - pts[0].y) < 0.6);
    const seq = from ? [...from.slice(-5, -1), ...pts] : pts;
    for (let k = 3; k < seq.length - 3; k++) {
      const u = { x: seq[k].x - seq[k - 3].x, y: seq[k].y - seq[k - 3].y }, v = { x: seq[k + 3].x - seq[k].x, y: seq[k + 3].y - seq[k].y };
      const lu = Math.hypot(u.x, u.y), lv = Math.hypot(v.x, v.y);
      if (lu < 0.5 || lv < 0.5) continue;
      if ((u.x * v.x + u.y * v.y) / (lu * lv) < Math.cos(26 * Math.PI / 180) && !out.some((p) => Math.hypot(p.x - seq[k].x, p.y - seq[k].y) < 8)) out.push(seq[k]);
    }
  });
  return out.length;
}

// Place every note where its arrow is shortest and clearest, draw it and its arrows into layer.
// obstacles: { boxes, labels, points } in chart coordinates. Returns the area the notes take up.
export function drawNotes(layer, notes, graph, obstacles, handlers) {
  if (!notes.length) return null;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'fnotes-svg');
  svg.innerHTML = `<defs><filter id="crayon" x="-10%" y="-10%" width="120%" height="120%">
      <feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="3" result="wobble"/>
      <feDisplacementMap in="SourceGraphic" in2="wobble" scale="3" result="drawn"/>
      <feTurbulence type="fractalNoise" baseFrequency="1.4" numOctaves="1" seed="8" result="grain"/>
      <feColorMatrix in="grain" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -2.4 2.05" result="wax"/>
      <feComposite in="drawn" in2="wax" operator="in"/>
    </filter></defs>`;
  layer.insertBefore(svg, layer.firstChild); // first in the layer, so the arrows pass behind the boxes (still above the link lines)
  const boxRect = (n) => ({ x0: n.x, y0: n.y, x1: n.x + n.w, y1: n.y + n.h });
  const { boxes, labels, frames = [] } = obstacles;
  landed = [...(obstacles.ports || [])];
  if (obstacles.step) spacing = obstacles.step;
  const points = asGrid(obstacles.points || []), wires = asGrid(obstacles.wires || []);
  const placed = [];
  const B = graph.bounds;
  let area = { x0: 0, y0: 0, x1: B.w, y1: B.h };
  let loose = 0; // notes with nothing to point at go along the top margin
  for (const note of notes) {
    const lines = wrap(note.title);
    // measured in the note's own hand, so the box the placement keeps clear is the box the words fill
    const bold = note.severity === 'wreck' || note.severity === 'high';
    const w = Math.max(...lines.map((l) => measure(l, bold))) + 14, h = lines.length * LINE + 8;
    const targets = note.targets.map((id) => graph.byId.get(id)).filter(Boolean).map((n) => (n.host ? graph.byId.get(n.host) : n));
    const tRects = targets.map(boxRect);
    let best = null;
    const tryAt = (cx, cy, base) => {
      const r = { x0: cx - w / 2, y0: cy - h / 2, x1: cx + w / 2, y1: cy + h / 2 };
      let c = base;
      for (const b of boxes) c += overlap({ x0: r.x0 - 10, y0: r.y0 - 10, x1: r.x1 + 10, y1: r.y1 + 10 }, b) * 10;
      // the words never cross a box edge or a group's border; wholly inside a group is fine (a little margin for the tilt)
      const g = { x0: r.x0 - 6, y0: r.y0 - 6, x1: r.x1 + 6, y1: r.y1 + 6 };
      for (const b of boxes) if (overlap(g, b) > 0) c += 1e6;
      for (const f of frames) if (overlap(g, f) > 0 && !(g.x0 >= f.x0 && g.x1 <= f.x1 && g.y0 >= f.y0 && g.y1 <= f.y1)) c += 1e6;
      for (const l of labels) c += overlap(r, l) * 6;
      for (const p of placed) c += overlap({ x0: r.x0 - 14, y0: r.y0 - 14, x1: r.x1 + 14, y1: r.y1 + 14 }, p) * 10;
      c += points.count(r, 4) * 40;
      c += wires.count(r, 6) * 1e5; // the words never sit on a link line
      // too close to a target: the arrow would be a stub
      for (const t of tRects) { const gx = Math.max(0, t.x0 - r.x1, r.x0 - t.x1), gy = Math.max(0, t.y0 - r.y1, r.y0 - t.y1); if (Math.hypot(gx, gy) < MIN_ARROW) c += 1.5e5; }
      if (best && c >= best.c) return; // cannot win: skip planning the arrow
      let plan = null;
      if (tRects.length) { plan = planArrow(r, tRects, boxes, points, placed, labels); c += plan.cross * 90 + plan.len * 0.35; }
      if (!best || c < best.c) best = { c, r, plan };
    };
    if (tRects.length) {
      // try round each target, and round the middle of them all when there are several
      const centres = tRects.map((t) => ({ x: (t.x0 + t.x1) / 2, y: (t.y0 + t.y1) / 2, hw: (t.x1 - t.x0) / 2, hh: (t.y1 - t.y0) / 2 }));
      if (centres.length > 1) centres.push({ x: centres.reduce((s, c) => s + c.x, 0) / centres.length, y: centres.reduce((s, c) => s + c.y, 0) / centres.length, hw: 0, hh: 0 });
      for (const t of centres) for (const d of [60, 100, 140, 200, 270, 340]) for (let a = 0; a < 360; a += 20) {
        const rad = a * Math.PI / 180;
        tryAt(t.x + Math.cos(rad) * (t.hw + d + w / 2), t.y + Math.sin(rad) * (t.hh + d * 0.6 + h / 2), 0);
      }
      // nowhere near was clear of boxes, borders and lines: search a wider field, nearest first
      if (best.c >= 1e5) {
        const m = centres[centres.length - 1], spots = [];
        for (let y = -700; y <= 700; y += 22) for (let x = -800; x <= 800; x += 26) spots.push([x, y]);
        spots.sort((p, q) => Math.hypot(p[0], p[1]) - Math.hypot(q[0], q[1]));
        for (const [x, y] of spots) tryAt(m.x + x, m.y + y, 0);
      }
    } else {
      for (let k = 0; k < 12; k++) tryAt(w / 2 + loose + k * 40, -h / 2 - 34, k * 10);
      loose = best.r.x1 + 30;
    }
    const r = best.r;
    placed.push(r);
    area = { x0: Math.min(area.x0, r.x0), y0: Math.min(area.y0, r.y0), x1: Math.max(area.x1, r.x1), y1: Math.max(area.y1, r.y1) };

    // the note itself: short red words, slightly askew
    const tilt = ((note.id.length * 7) % 5) - 2;
    const el = document.createElement('div');
    el.className = `fnote no-codex kind-${note.kind}${note.severity ? ` sev-${note.severity}` : ''}`;
    el.dataset.targets = targets.map((n) => n.id).join(' ');
    el.dataset.note = note.id;
    Object.assign(el.style, { left: `${r.x0}px`, top: `${r.y0}px`, width: `${w}px`, height: `${h}px`, transform: `rotate(${tilt * 0.8}deg)` });
    el.innerHTML = lines.map((l) => `<span>${esc(l)}</span>`).join('');
    el.onmouseenter = () => handlers.enter(note, el);
    el.onmouseleave = () => handlers.leave(note, el);
    el.onclick = (ev) => { ev.stopPropagation(); handlers.click(note, el); };
    layer.appendChild(el);

    // the arrow: trunk and branches as drawn by planArrow, an open two-stroke head on every branch
    if (best.plan?.strokes.length) {
      let d = '', last = null;
      const heads = [];
      // one unbroken line wherever a stroke starts where the last one ended, so the joins are smooth crayon rather
      // than two caps butting together; each head goes on afterwards as one chevron drawn through the tip
      for (const [a, c, b, head, c2, nrm] of best.plan.strokes) {
        const join = last && Math.hypot(a.x - last.x, a.y - last.y) < 0.5;
        d += (join ? '' : `M${a.x} ${a.y} `) + (c2 ? `C${c.x} ${c.y} ${c2.x} ${c2.y} ${b.x} ${b.y} ` : `Q${c.x} ${c.y} ${b.x} ${b.y} `);
        last = b;
        if (head) {
          // the head points straight into the side it lands on
          const k = c2 || c, ang = nrm ? Math.atan2(-nrm.y, -nrm.x) : Math.atan2(b.y - k.y, b.x - k.x);
          const wing = (s) => `${b.x - Math.cos(ang + s) * 15} ${b.y - Math.sin(ang + s) * 15}`;
          heads.push(`M${wing(-0.5)} L${b.x} ${b.y} L${wing(0.5)} `);
          landed.push({ x: b.x, y: b.y }); // the next note's heads keep clear of this one
          last = null;
        }
        for (const p of [a, c, b, ...(c2 ? [c2] : [])]) area = { x0: Math.min(area.x0, p.x), y0: Math.min(area.y0, p.y), x1: Math.max(area.x1, p.x), y1: Math.max(area.y1, p.y) };
      }
      d += heads.join('');
      // later notes keep their words and arrows off this arrow
      for (const s of best.plan.strokes) for (let i = 1; i < 16; i++) points.add(at(s, i / 16));
      const g = document.createElementNS(NS, 'g');
      g.setAttribute('class', `fnote-arrow kind-${note.kind}`);
      g.dataset.note = note.id;
      g.innerHTML = `<path d="${d}"/>`;
      svg.appendChild(g);
    }
  }
  return area;
}

// The full analysis behind a note, in item-tooltip style, beside it on screen.
let tip, pinned = null;
const CARD_MAX = 620; // a card's pop-up is never taller than this; its body scrolls
const LOOSE = /^(gotcha|gap|untapped|suggestion):(\d+)$/;
// The note whose tip is pinned open (clicked), or null. While one is pinned, hovering other notes leaves it be.
export const pinnedNote = () => pinned?.note || null;
export function showNoteTip(note, el, avoid = []) {
  if (pinned) return;
  tip ||= Object.assign(document.createElement('div'), { className: 'fnote-tip no-codex' });
  if (!tip.isConnected) document.body.appendChild(tip);
  // (a note that can be pinned keeps room by its title for the close button, so pinning does not rewrap it)
  // a card from the chart brings its own markup (the item-tooltip card), which Codex names are linked in
  if (note.html) {
    tip.className = 'fnote-tip card-tip pinnable';
    tip.innerHTML = note.html;
    // everything under the card's header scrolls, so the header and (once pinned) the ask box stay in view
    const card = tip.querySelector(':scope > .tip');
    if (card) {
      const body = Object.assign(document.createElement('div'), { className: 'tip-scroll' });
      body.append(...[...card.children].filter((c) => !c.classList.contains('tip-head')));
      card.append(body);
      card.style.maxHeight = `${Math.min(CARD_MAX, innerHeight - 16)}px`;
    }
    return placeTip(note, el, avoid);
  }
  tip.className = `fnote-tip no-codex kind-${note.kind}${LOOSE.test(note.id) ? ' pinnable' : ''}`;
  const chips = [{ gotcha: '1.0 gotcha', untapped: 'Untapped', suggestion: 'Suggestion' }[note.kind] || 'Gap', (note.kind === 'untapped' || note.kind === 'suggestion') && note.severity ? `${note.severity} value` : note.severity, note.status].filter(Boolean);
  tip.innerHTML = `<div class="fnote-tip-head"><b>${esc(note.title)}</b><div>${chips.map((c) => `<span>${esc(c)}</span>`).join('')}</div></div>` +
    note.rows.map(([k, t]) => `<div class="fnote-tip-row">${k ? `<em>${esc(k)}</em>` : ''}${esc(t)}</div>`).join('') +
    (LOOSE.test(note.id) ? '<div class="fnote-tip-hint">Click to pin and ask Counsel</div>' : '');
  placeTip(note, el, avoid);
}
function placeTip(note, el, avoid) {
  const r = el.getBoundingClientRect();
  tip.style.display = 'block';
  const tw = tip.offsetWidth, th = tip.offsetHeight;
  // the note's cards light up as it is hovered: put the tip where it hides the least of them (and of the note)
  const keep = [...avoid, r];
  const fit = (x, y) => [Math.min(Math.max(8, x), innerWidth - tw - 8), Math.min(Math.max(8, y), innerHeight - th - 8)];
  const cover = ([x, y]) => keep.reduce((s, b) => s + Math.max(0, Math.min(x + tw, b.right) - Math.max(x, b.left)) * Math.max(0, Math.min(y + th, b.bottom) - Math.max(y, b.top)), 0);
  const g = 14, spots = [
    [r.right + g, r.top - 6], [r.left - tw - g, r.top - 6],
    [r.left, r.bottom + g], [r.left, r.top - th - g],
    [r.right - tw, r.bottom + g], [r.right - tw, r.top - th - g],
    [r.right + g, r.bottom - th], [r.left - tw - g, r.bottom - th],
  ].map(([x, y]) => fit(x, y));
  // ties go to the earliest spot, so a tip with nothing to dodge still sits to the right of its note
  let best = spots[0], least = cover(best);
  for (const s of spots.slice(1)) { const c = cover(s); if (c < least - 1) { best = s; least = c; } }
  // nowhere is clear: try the four corners of the screen before settling (a card's tip stays beside its card)
  if (least > 0 && !note.html) for (const s of [fit(8, 8), fit(innerWidth, 8), fit(8, innerHeight), fit(innerWidth, innerHeight)]) { const c = cover(s); if (c < least - 1) { best = s; least = c; } }
  tip.style.left = `${best[0]}px`; tip.style.top = `${best[1]}px`;
}
export function hideNoteTip() { if (tip && !pinned) tip.style.display = 'none'; }

// Pin a gotcha, gap or untapped note's tip where it is and add a box under its text for the player to write to
// Counsel. ask(kind, index, text) starts the run and resolves true once it has; onClose runs when the pin lets go.
// The pin lets go on the close button, Escape, a click elsewhere, or once Counsel has the question.
export function pinNoteTip(note, el, avoid, ask, onClose) {
  const m = LOOSE.exec(note.id);
  if (!m) return false;
  return pinTip(note, el, avoid, (text) => ask(m[1], +m[2], text), onClose);
}
// The same pinned tip for a card on the chart (a skill, an item, a mechanic): note is { id, kind: 'card', title,
// chips, rows, color }. Its box needs words: ask(text) sends them to Counsel with the card as their subject.
export const pinCardTip = (note, el, avoid, ask, onClose) => pinTip(note, el, avoid, ask, onClose, { must: true, hint: `Ask Counsel about ${note.title}…` });
function pinTip(note, el, avoid, ask, onClose, { must = false, hint = 'Tell Counsel what you know, or what to look at. Optional.' } = {}) {
  unpinNoteTip();
  showNoteTip(note, el, avoid);
  tip.classList.add('pinned');
  tip.querySelector('.fnote-tip-hint')?.remove();
  const close = Object.assign(document.createElement('button'), { type: 'button', className: 'fnote-tip-close', title: 'Close (Esc)', textContent: '×' });
  const host = tip.querySelector(':scope > .tip') || tip;
  host.append(close);
  const box = document.createElement('div');
  box.className = 'fnote-ask no-codex';
  box.innerHTML = `<textarea rows="3" placeholder="${esc(hint)}"></textarea>
    <div class="fnote-ask-row"><span>Ctrl+Enter to send</span><button type="button" class="btn-gold small">Ask Counsel</button></div>`;
  host.append(box);
  const text = box.querySelector('textarea'), go = box.querySelector('button');
  const send = async () => {
    if (go.disabled) return;
    if (must && !text.value.trim()) { text.focus(); return; }
    go.disabled = true; go.textContent = 'Asking…';
    if (await ask(text.value.trim())) unpinNoteTip();
    else { go.disabled = false; go.textContent = 'Ask Counsel'; }
  };
  go.onclick = send;
  close.onclick = () => unpinNoteTip('close');
  text.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(); } });
  const away = (e) => { if (!tip.contains(e.target) && !el.contains(e.target)) unpinNoteTip(); };
  const onEsc = (e) => { if (e.key === 'Escape') unpinNoteTip('close'); };
  document.addEventListener('pointerdown', away, true);
  document.addEventListener('keydown', onEsc);
  pinned = { note, onClose, off: () => { document.removeEventListener('pointerdown', away, true); document.removeEventListener('keydown', onEsc); } };
  // the box grows the tip downwards; only where the screen runs out does it move up, by no more than it must
  // (and a tip taller than the screen scrolls)
  const b = tip.getBoundingClientRect();
  if (b.bottom > innerHeight - 8) tip.style.top = `${Math.max(8, innerHeight - 8 - b.height)}px`;
  const room = innerHeight - tip.getBoundingClientRect().top - 8;
  // a card keeps its box in its frame and scrolls its body instead
  if (host !== tip) host.style.maxHeight = `${Math.min(CARD_MAX, room)}px`;
  else {
    tip.style.maxHeight = `${room}px`;
    if (tip.scrollHeight > tip.clientHeight) tip.scrollTop = tip.scrollHeight; // too tall for the screen: show the box
  }
  text.focus({ preventScroll: true });
  return true;
}
// how: 'close' when the player shut it (the close button or Escape); onClose is told.
export function unpinNoteTip(how) {
  if (!pinned) return;
  const { off, onClose } = pinned;
  pinned = null; off();
  tip.classList.remove('pinned');
  tip.style.display = 'none'; tip.style.maxHeight = '';
  onClose?.(how);
}
