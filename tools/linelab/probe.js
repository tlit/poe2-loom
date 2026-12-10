// Line lab probe: evaluated in the Flow page (one layout at a time). Measures every link line, port, arrowhead,
// crayon head and label on the chart, and returns { metrics, issues, map }. Issues carry chart coordinates, so the
// runner can photograph each one. Thresholds are the house rules the lines are meant to keep.
(async () => {
  const RULES = {
    corner: 35, // degrees the heading may turn within 4px: more is a sharp corner
    slantMin: 1.5, slantMax: 15, slantLen: 24, // a run this far off the axes for this long reads as almost straight
    lane: 11, // parallel straight runs closer than this crowd each other (2px or less: one on top of the other)
    overlapMin: 16,
    portMin: 12, // link ends on one side of a card at least this far apart
    crayonMin: 28, // a crayon head this far from any other head on its side
    ringNear: 16, // running this close outside a group it does not belong to is hugging its rim
    head: 15, // the last stretch into an arrowhead, which should be straight and square to the side
    jogClear: 12, // a link that steps off its lane and back is a needless jog unless a card or group border lies this near its lane in between
  };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  await wait(50);
  const nodeEls = [...document.querySelectorAll('.fnode:not(.is-sub)')];
  const boxes = nodeEls.map((n) => ({ id: n.dataset.id, x0: n.offsetLeft, y0: n.offsetTop, x1: n.offsetLeft + n.offsetWidth, y1: n.offsetTop + n.offsetHeight }));
  const byId = new Map(boxes.map((b) => [b.id, b]));
  // a card inside a compound: its links count as the compound's
  for (const s of document.querySelectorAll('.fnode.is-sub')) {
    const x = s.offsetLeft, y = s.offsetTop;
    const host = boxes.find((b) => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1);
    if (host) byId.set(s.dataset.id, host);
  }
  const rings = [...document.querySelectorAll('g.ring')].map((g) => { const b = g.querySelector('.ring-line').getBBox(); return { id: g.dataset.group, x0: b.x, y0: b.y, x1: b.x + b.width, y1: b.y + b.height }; });
  const inside = (p, r, m = 0) => p.x > r.x0 + m && p.x < r.x1 - m && p.y > r.y0 + m && p.y < r.y1 - m;
  const centre = (b) => b && { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 };

  // every link line, sampled every 1px
  const links = [];
  for (const g of document.querySelectorAll('g.edge:not(.edge-capg)')) {
    const path = g.querySelector('.edge-line');
    if (!path || getComputedStyle(path).display === 'none') continue;
    const L = path.getTotalLength();
    const pts = [];
    for (let i = 0; i <= L; i += 1) pts.push(path.getPointAtLength(i));
    if (pts.length < 2) continue;
    pts.push(path.getPointAtLength(L));
    links.push({ id: `${g.dataset.from}>${g.dataset.to}`, from: byId.get(g.dataset.from), to: byId.get(g.dataset.to), pts, L });
  }

  const issues = [];
  const add = (kind, link, p, note = '') => issues.push({ kind, link, x: Math.round(p.x), y: Math.round(p.y), note });
  const m = { links: links.length, sharp: 0, slanted: 0, crowded: 0, shared: 0, crossings: 0, behind: 0, trespass: 0, ringHug: 0, leavesGroup: 0, headBent: 0, jog: 0, portCrowd: 0, crayonCrowd: 0, labelClash: 0, length: 0 };
  const deg = (a) => (a * 180) / Math.PI;
  const offAxis = (dx, dy) => { const a = Math.abs(deg(Math.atan2(dy, dx))) % 90; return Math.min(a, 90 - a); };

  const runs = []; // straight axis-aligned runs: { link, axis, c, a0, a1 }
  for (const k of links) {
    const P = k.pts;
    m.length += k.L;
    // sharp corners: the heading turns hard within a few px
    let last = -99;
    for (let i = 4; i < P.length - 4; i++) {
      const a = Math.atan2(P[i].y - P[i - 4].y, P[i].x - P[i - 4].x), b = Math.atan2(P[i + 4].y - P[i].y, P[i + 4].x - P[i].x);
      let t = Math.abs(deg(b - a)); if (t > 180) t = 360 - t;
      if (t > RULES.corner && i - last > 8) { m.sharp++; add('sharp corner', k.id, P[i], `${Math.round(t)}° in 8px`); last = i; }
    }
    // almost straight: long stretches a little off the axes
    // (only unbroken stretches count: the start and end of a round corner pass through those angles briefly)
    let slant = 0, slantAt = null, run = 0, runAt = null;
    for (let i = 3; i <= P.length; i += 3) {
      const o = i < P.length ? offAxis(P[i].x - P[i - 3].x, P[i].y - P[i - 3].y) : 0;
      if (o >= RULES.slantMin && o <= RULES.slantMax) { run += 3; runAt ||= P[i]; continue; }
      if (run >= 12) { slant += run; slantAt ||= runAt; }
      run = 0; runAt = null;
    }
    if (slant >= RULES.slantLen) { m.slanted++; add('almost straight', k.id, slantAt, `${slant}px off the axis by 1.5-15°`); }
    // straight runs, for the lane checks
    let s = 0;
    for (let i = 1; i <= P.length; i++) {
      const ok = i < P.length && offAxis(P[i].x - P[i - 1].x, P[i].y - P[i - 1].y) < 0.6 && (Math.abs(P[i].x - P[s].x) < 0.8 || Math.abs(P[i].y - P[s].y) < 0.8);
      if (!ok) {
        if (i - 1 - s >= RULES.overlapMin) {
          const v = Math.abs(P[i - 1].x - P[s].x) < 0.8;
          runs.push({ link: k.id, axis: v ? 'v' : 'h', c: v ? P[s].x : P[s].y, a0: Math.min(v ? P[s].y : P[s].x, v ? P[i - 1].y : P[i - 1].x), a1: Math.max(v ? P[s].y : P[s].x, v ? P[i - 1].y : P[i - 1].x) });
        }
        s = i;
      }
    }
    // needless jogs: the link steps off its lane and comes back to it, though the lane is open all the way
    // (short runs count here: a port's stub is only ~10px)
    const own = [];
    for (let i = 1, s0 = 0; i <= P.length; i++) {
      const ok = i < P.length && offAxis(P[i].x - P[i - 1].x, P[i].y - P[i - 1].y) < 0.6 && (Math.abs(P[i].x - P[s0].x) < 0.8 || Math.abs(P[i].y - P[s0].y) < 0.8);
      if (!ok) {
        if (i - 1 - s0 >= 4) { const v = Math.abs(P[i - 1].x - P[s0].x) < 0.8; own.push({ axis: v ? 'v' : 'h', c: v ? P[s0].x : P[s0].y, from: v ? P[s0].y : P[s0].x, to: v ? P[i - 1].y : P[i - 1].x }); }
        s0 = i;
      }
    }
    jogs: for (let i = 0; i < own.length; i++) for (let j = i + 2; j < own.length; j++) {
      const a = own[i], b = own[j], mid = own.slice(i + 1, j).filter((r) => r.axis === a.axis);
      if (b.axis !== a.axis || Math.abs(a.c - b.c) > 2 || !mid.length || mid.some((r) => Math.abs(r.c - a.c) <= 2)) continue;
      // the straight way from a's end to b's start along a's lane: is a card or a group border in it?
      const lo = Math.min(a.to, b.from), hi = Math.max(a.to, b.from), v = a.axis === 'v', cl = RULES.jogClear;
      const blockedBy = boxes.find((bx) => (v ? bx.x0 - cl < a.c && bx.x1 + cl > a.c && bx.y0 < hi && bx.y1 > lo : bx.y0 - cl < a.c && bx.y1 + cl > a.c && bx.x0 < hi && bx.x1 > lo));
      const border = rings.find((r) => (v ? [r.x0, r.x1].some((x) => Math.abs(x - a.c) < cl) && r.y0 < hi && r.y1 > lo : [r.y0, r.y1].some((y) => Math.abs(y - a.c) < cl) && r.x0 < hi && r.x1 > lo));
      if (blockedBy || border) continue;
      const step = Math.max(...mid.map((r) => Math.abs(r.c - a.c)));
      m.jog++;
      add('needless jog', k.id, v ? { x: a.c, y: a.to } : { x: a.to, y: a.c }, `steps ${step.toFixed(0)}px off its lane and back over ${Math.round(hi - lo)}px of open lane`);
      break jogs;
    }
    // behind cards that are not its ends; through or along groups it does not belong to; out of its own group
    const ends = new Set([k.from, k.to]);
    let behind = 0, behindAt = null;
    for (const p of P) for (const b of boxes) if (!ends.has(b) && inside(p, b, -1)) { behind++; behindAt ||= p; }
    if (behind) { m.behind++; add('behind a card', k.id, behindAt, `${behind}px`); }
    const ca = centre(k.from), cb = centre(k.to);
    for (const r of rings) {
      const ina = ca && inside(ca, r), inb = cb && inside(cb, r);
      if (ina && inb) {
        const out = P.filter((p) => !inside(p, r, -1)).length;
        if (out) { m.leavesGroup++; add('leaves its own group', k.id, P.find((p) => !inside(p, r, -1)), `${out}px outside ${r.id}`); }
        continue;
      }
      if (ina || inb) continue;
      const tres = P.filter((p) => inside(p, r, 3));
      if (tres.length) { m.trespass++; add('through a group', k.id, tres[0], `${tres.length}px inside ${r.id}`); }
      const hug = P.filter((p) => !inside(p, r) && inside(p, r, -RULES.ringNear));
      if (hug.length > 20) { m.ringHug++; add('hugging a group', k.id, hug[0], `${hug.length}px by ${r.id}`); }
    }
    // the arrowhead: the last stretch straight, and square to the side it lands on
    const e = P[P.length - 1], q = P[Math.max(0, P.length - 1 - RULES.head)];
    const ux = e.x - q.x, uy = e.y - q.y, ul = Math.hypot(ux, uy) || 1;
    let worst = 0;
    for (let t = 2; t < RULES.head; t += 2) { const r = P[P.length - 1 - t]; if (r) worst = Math.max(worst, Math.abs(((r.x - e.x) * uy - (r.y - e.y) * ux) / ul)); }
    if (worst > 1 || offAxis(ux, uy) > 3) { m.headBent++; add('head off its line', k.id, e, `${worst.toFixed(1)}px off, ${offAxis(ux, uy).toFixed(1)}° skew`); }
  }

  // lanes: parallel straight runs of different links too close together
  for (let i = 0; i < runs.length; i++) for (let j = i + 1; j < runs.length; j++) {
    const a = runs[i], b = runs[j];
    if (a.link === b.link || a.axis !== b.axis) continue;
    const gap = Math.abs(a.c - b.c), ov = Math.min(a.a1, b.a1) - Math.max(a.a0, b.a0);
    if (gap >= RULES.lane || ov < RULES.overlapMin) continue;
    const at = a.axis === 'v' ? { x: a.c, y: Math.max(a.a0, b.a0) + ov / 2 } : { x: Math.max(a.a0, b.a0) + ov / 2, y: a.c };
    if (gap <= 2) { m.shared++; add('lines on top of each other', `${a.link} / ${b.link}`, at, `${Math.round(ov)}px`); }
    else { m.crowded++; add('lines crowding', `${a.link} / ${b.link}`, at, `${gap.toFixed(1)}px apart for ${Math.round(ov)}px`); }
  }

  // crossings between different links (sampled every 4px, bucketed)
  const segs = [];
  links.forEach((k, li) => { for (let i = 4; i < k.pts.length; i += 4) segs.push({ li, a: k.pts[i - 4], b: k.pts[i] }); });
  const cell = 40, grid = new Map();
  segs.forEach((s, si) => {
    const x0 = Math.floor(Math.min(s.a.x, s.b.x) / cell), x1 = Math.floor(Math.max(s.a.x, s.b.x) / cell), y0 = Math.floor(Math.min(s.a.y, s.b.y) / cell), y1 = Math.floor(Math.max(s.a.y, s.b.y) / cell);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) { const key = x + ',' + y; (grid.get(key) || grid.set(key, []).get(key)).push(si); }
  });
  const crossed = new Set();
  const cross = (p, q, r, s) => { const d = (q.x - p.x) * (s.y - r.y) - (q.y - p.y) * (s.x - r.x); if (Math.abs(d) < 1e-9) return false; const t = ((r.x - p.x) * (s.y - r.y) - (r.y - p.y) * (s.x - r.x)) / d, u = ((r.x - p.x) * (q.y - p.y) - (r.y - p.y) * (q.x - p.x)) / d; return t > 0 && t < 1 && u > 0 && u < 1; };
  for (const list of grid.values()) for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const s = segs[list[i]], t = segs[list[j]];
    if (s.li === t.li) continue;
    const key = `${Math.min(list[i], list[j])}|${Math.max(list[i], list[j])}`;
    if (crossed.has(key)) continue;
    // links that share an end card meet there: not a crossing
    if (cross(s.a, s.b, t.a, t.b)) { crossed.add(key); }
  }
  m.crossings = crossed.size;

  // ports: link ends on one side of a card, and crayon heads
  const sideOf = (b, p) => { const d = [['L', Math.abs(p.x - b.x0)], ['R', Math.abs(p.x - b.x1)], ['T', Math.abs(p.y - b.y0)], ['B', Math.abs(p.y - b.y1)]].sort((u, v) => u[1] - v[1])[0]; return d[1] < 10 ? d[0] : null; };
  const ports = new Map();
  for (const k of links) for (const [b, p] of [[k.from, k.pts[0]], [k.to, k.pts[k.pts.length - 1]]]) {
    if (!b) continue;
    const s = sideOf(b, p); if (!s) continue;
    const key = b.id + s; (ports.get(key) || ports.set(key, []).get(key)).push({ p, along: s === 'L' || s === 'R' ? p.y : p.x, link: k.id, crayon: false });
  }
  for (const path of document.querySelectorAll('.fnotes-svg path')) for (const mm of (path.getAttribute('d') || '').matchAll(/L([-\d.]+) ([-\d.]+) L/g)) {
    const p = { x: +mm[1], y: +mm[2] };
    const b = boxes.find((bb) => p.x > bb.x0 - 12 && p.x < bb.x1 + 12 && p.y > bb.y0 - 12 && p.y < bb.y1 + 12);
    if (!b) continue;
    const s = sideOf(b, p); if (!s) continue;
    const key = b.id + s; (ports.get(key) || ports.set(key, []).get(key)).push({ p, along: s === 'L' || s === 'R' ? p.y : p.x, link: 'crayon', crayon: true });
  }
  for (const list of ports.values()) for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const a = list[i], b = list[j], gap = Math.abs(a.along - b.along);
    if (a.crayon || b.crayon) { if (gap < RULES.crayonMin) { m.crayonCrowd++; add('crayon head crowded', `${a.link} / ${b.link}`, a.p, `${gap.toFixed(0)}px`); } }
    else if (gap < RULES.portMin) { m.portCrowd++; add('ports crowded', `${a.link} / ${b.link}`, a.p, `${gap.toFixed(0)}px`); }
  }

  // labels: never over a card or another label
  const labels = [...document.querySelectorAll('.edge-label')].map((l) => { const r = l.querySelector('rect').getBBox(), t = l.transform.baseVal.consolidate()?.matrix; return t ? { x0: t.e + r.x, y0: t.f + r.y, x1: t.e + r.x + r.width, y1: t.f + r.y + r.height } : null; }).filter(Boolean);
  const ov = (a, b) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 2 && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > 2;
  labels.forEach((l, i) => {
    if (boxes.some((b) => ov(l, b))) { m.labelClash++; add('label over a card', '', { x: l.x0, y: l.y0 }); }
    labels.slice(i + 1).forEach((o) => { if (ov(l, o)) { m.labelClash++; add('labels overlap', '', { x: l.x0, y: l.y0 }); } });
  });

  m.length = Math.round(m.length);
  // chart coordinates to screen: from any card
  const n0 = nodeEls[0], br = n0.getBoundingClientRect(), k = br.width / n0.offsetWidth;
  return { metrics: m, issues, map: { k, ox: br.left - n0.offsetLeft * k, oy: br.top - n0.offsetTop * k } };
})()
