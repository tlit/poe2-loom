// Flow notes: gaps and gotchas written on the chart's background in red crayon, no box, with a hand-drawn
// curved arrow to each thing they are about. Hovering the short note shows the full analysis.
// Sources: nodes of type "gap" (taken out of the chart and turned into notes), analysis.gaps[] and the
// unsettled analysis.gotchas[]. A gap or gotcha names its nodes in "nodes": [ids]; without that, the nodes
// whose names appear in its text are used.
import { esc } from './core.js';

const NS = 'http://www.w3.org/2000/svg';
const LINE = 20, CH = 8.2, WRAP = 22; // line height, rough glyph width and wrap length of the hand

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
    // a gap that restates a gap node ("Spirit" and the "Spirit budget" node) adds to that note, not a second one
    const key = String(g.title).toLowerCase();
    const same = notes.find((n) => n.id.startsWith('node:') && (n.title.toLowerCase().includes(key) || key.includes(n.title.toLowerCase())));
    if (same) {
      if (g.detail) same.rows.push(['', g.detail]);
      same.targets = ids([...(g.nodes || []), ...same.targets], '');
      continue;
    }
    notes.push({
      id: `gap:${i}`, kind: 'gap', title: g.title, severity: g.severity,
      rows: [['', g.detail]].filter(([, t]) => t),
      targets: ids(g.nodes, `${g.title} ${g.detail || ''}`),
    });
  }
  for (const [i, g] of (an.gotchas || []).entries()) {
    if (g.status === 'safe') continue;
    notes.push({
      id: `gotcha:${i}`, kind: 'gotcha', title: g.title, severity: g.severity, status: g.status,
      rows: [['Why', g.why], ['Confirm', g.confirm], ['If it goes wrong', g.workaround], ['Knock-on', g.knockOn]].filter(([, t]) => t),
      targets: ids(g.nodes, `${g.title} ${g.why || ''} ${g.workaround || ''}`),
    });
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

const overlap = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
const inside = (p, r, m = 0) => p.x > r.x0 - m && p.x < r.x1 + m && p.y > r.y0 - m && p.y < r.y1 + m;

// The point on box r nearest to p, pushed out by gap.
function nearestOn(r, p, gap) {
  const x = Math.max(r.x0, Math.min(p.x, r.x1)), y = Math.max(r.y0, Math.min(p.y, r.y1));
  const dx = p.x - x, dy = p.y - y, d = Math.hypot(dx, dy) || 1;
  if (x > r.x0 && x < r.x1 && y > r.y0 && y < r.y1) return { x, y: r.y0 - gap }; // p is inside: aim at the top
  return { x: x + (dx / d) * gap, y: y + (dy / d) * gap };
}

// Place every note in the clearest spot near what it points at, draw it and its arrows into layer.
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
  layer.appendChild(svg);
  const boxRect = (n) => ({ x0: n.x, y0: n.y, x1: n.x + n.w, y1: n.y + n.h });
  const boxes = obstacles.boxes, labels = obstacles.labels, points = obstacles.points;
  const placed = [];
  const B = graph.bounds;
  let area = { x0: 0, y0: 0, x1: B.w, y1: B.h };
  // notes with nothing to point at go along the top margin
  let loose = 0;
  for (const note of notes) {
    const lines = wrap(note.title);
    const w = Math.max(...lines.map((l) => l.length)) * CH + 10, h = lines.length * LINE + 6;
    const targets = note.targets.map((id) => graph.byId.get(id)).filter(Boolean).map((n) => (n.host ? graph.byId.get(n.host) : n));
    let best = null;
    const tryAt = (cx, cy, d) => {
      const r = { x0: cx - w / 2, y0: cy - h / 2, x1: cx + w / 2, y1: cy + h / 2 };
      let c = d * 0.5;
      for (const b of boxes) c += overlap({ x0: r.x0 - 10, y0: r.y0 - 10, x1: r.x1 + 10, y1: r.y1 + 10 }, b) * 10;
      for (const l of labels) c += overlap(r, l) * 6;
      for (const p of placed) c += overlap({ x0: r.x0 - 14, y0: r.y0 - 14, x1: r.x1 + 14, y1: r.y1 + 14 }, p) * 10;
      for (const p of points) if (inside(p, r, 4)) c += 40;
      // the arrow should not have to cross other boxes to reach its target
      for (const t of targets) {
        const tr = boxRect(t);
        for (let k = 1; k < 10; k++) {
          const q = { x: cx + ((tr.x0 + tr.x1) / 2 - cx) * k / 10, y: cy + ((tr.y0 + tr.y1) / 2 - cy) * k / 10 };
          if (boxes.some((b) => !(b.x0 === tr.x0 && b.y0 === tr.y0) && inside(q, b))) c += 120;
        }
      }
      if (!best || c < best.c) best = { c, r };
    };
    if (targets.length) {
      const t = boxRect(targets[0]);
      const tc = { x: (t.x0 + t.x1) / 2, y: (t.y0 + t.y1) / 2 };
      for (const d of [50, 90, 140, 200, 270]) for (let a = 0; a < 360; a += 20) {
        const rad = a * Math.PI / 180;
        tryAt(tc.x + Math.cos(rad) * ((t.x1 - t.x0) / 2 + d + w / 2), tc.y + Math.sin(rad) * ((t.y1 - t.y0) / 2 + d * 0.6 + h / 2), d);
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
    Object.assign(el.style, { left: `${r.x0}px`, top: `${r.y0}px`, width: `${w}px`, height: `${h}px`, transform: `rotate(${tilt * 0.8}deg)` });
    el.innerHTML = lines.map((l) => `<span>${esc(l)}</span>`).join('');
    el.onmouseenter = () => handlers.enter(note, el);
    el.onmouseleave = () => handlers.leave(note, el);
    el.onclick = (ev) => { ev.stopPropagation(); handlers.click(note); };
    layer.appendChild(el);

    // One curved stroke from the note. With several targets it runs as one trunk and forks, a branch to each,
    // every branch ending in an open two-stroke head.
    if (targets.length) {
      const nc = { x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2 };
      const ends = targets.map((t) => nearestOn(boxRect(t), nc, 6));
      const aim = { x: ends.reduce((s, e) => s + e.x, 0) / ends.length, y: ends.reduce((s, e) => s + e.y, 0) / ends.length };
      const start = nearestOn(r, aim, 4);
      const headAt = (end, from) => {
        const ang = Math.atan2(end.y - from.y, end.x - from.x);
        return [-0.5, 0.5].map((s) => `M${end.x} ${end.y} L${end.x - Math.cos(ang + s) * 12} ${end.y - Math.sin(ang + s) * 12}`).join(' ');
      };
      let d = '';
      const pts = [start];
      if (ends.length === 1) {
        const end = ends[0];
        const dx = end.x - start.x, dy = end.y - start.y, len = Math.hypot(dx, dy) || 1;
        const bow = Math.min(60, len * 0.3);
        const cp = { x: (start.x + end.x) / 2 - (dy / len) * bow, y: (start.y + end.y) / 2 + (dx / len) * bow };
        d = `M${start.x} ${start.y} Q${cp.x} ${cp.y} ${end.x} ${end.y} ${headAt(end, cp)}`;
        pts.push(cp);
      } else {
        // the fork sits part way to the targets' middle; the trunk bows a little, the branches carry on
        // from it in the trunk's direction before turning to their targets
        const dx = aim.x - start.x, dy = aim.y - start.y, len = Math.hypot(dx, dy) || 1;
        // how far each target lies along the trunk: targets behind it pull the fork back towards the note
        const along = ends.map((e) => { const ex = e.x - start.x, ey = e.y - start.y, el = Math.hypot(ex, ey) || 1; return (ex * dx + ey * dy) / (el * len); });
        const reach = Math.min(len * 0.45, 110) * Math.max(0.2, Math.min(1, Math.min(...along) + 0.3));
        const fork = { x: start.x + (dx / len) * reach, y: start.y + (dy / len) * reach };
        const tcp = { x: (start.x + fork.x) / 2 - (dy / len) * reach * 0.18, y: (start.y + fork.y) / 2 + (dx / len) * reach * 0.18 };
        d = `M${start.x} ${start.y} Q${tcp.x} ${tcp.y} ${fork.x} ${fork.y}`;
        for (const [i, end] of ends.entries()) {
          const bl = Math.hypot(end.x - fork.x, end.y - fork.y);
          const k = bl * 0.4 * Math.max(0, along[i]); // carry on along the trunk only as far as the target lies that way
          const cp = { x: fork.x + (dx / len) * k + (end.x - fork.x) * 0.15, y: fork.y + (dy / len) * k + (end.y - fork.y) * 0.15 };
          d += ` M${fork.x} ${fork.y} Q${cp.x} ${cp.y} ${end.x} ${end.y} ${headAt(end, cp)}`;
          pts.push(cp);
        }
        pts.push(tcp, fork);
      }
      const g = document.createElementNS(NS, 'g');
      g.setAttribute('class', `fnote-arrow kind-${note.kind}`);
      g.dataset.note = note.id;
      g.innerHTML = `<path d="${d}"/>`;
      svg.appendChild(g);
      for (const p of pts) area = { x0: Math.min(area.x0, p.x), y0: Math.min(area.y0, p.y), x1: Math.max(area.x1, p.x), y1: Math.max(area.y1, p.y) };
    }
    el.dataset.note = note.id;
  }
  return area;
}

// The full analysis behind a note, in item-tooltip style, beside it on screen.
let tip;
export function showNoteTip(note, el) {
  tip ||= Object.assign(document.createElement('div'), { className: 'fnote-tip no-codex' });
  if (!tip.isConnected) document.body.appendChild(tip);
  const chips = [note.kind === 'gotcha' ? '1.0 gotcha' : 'Gap', note.severity, note.status].filter(Boolean);
  tip.innerHTML = `<div class="fnote-tip-head"><b>${esc(note.title)}</b><div>${chips.map((c) => `<span>${esc(c)}</span>`).join('')}</div></div>` +
    note.rows.map(([k, t]) => `<div class="fnote-tip-row">${k ? `<em>${esc(k)}</em>` : ''}${esc(t)}</div>`).join('');
  const r = el.getBoundingClientRect();
  tip.style.display = 'block';
  const tw = tip.offsetWidth, th = tip.offsetHeight;
  let x = r.right + 14, y = r.top - 6;
  if (x + tw > innerWidth - 8) x = r.left - tw - 14;
  if (y + th > innerHeight - 8) y = innerHeight - th - 8;
  tip.style.left = `${Math.max(8, x)}px`; tip.style.top = `${Math.max(8, y)}px`;
}
export function hideNoteTip() { if (tip) tip.style.display = 'none'; }
