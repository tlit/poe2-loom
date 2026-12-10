// Passive-tree ingestion: turns whatever a builder site or data repo ships into
// one small, predictable shape ("loom-tree/1") that the viewer and the analyst use.
//
// loom-tree/1:
//   { format, id, label, era: 'pre'|'one', source, importedAt,
//     classes: [{ name, ascendancies: [name] }],
//     nodes:   [{ id, name, kind, stats: [str], x, y, asc?, starts?: [className], adj: [id] }],
//     bounds:  { minX, minY, maxX, maxY }, counts: { nodes, notables, keystones } }
//   kind: small | notable | keystone | socket | attribute | start | ascStart | mastery

export const FORMAT = 'loom-tree/1';
const POB_REPO = 'PathOfBuildingCommunity/PathOfBuilding-PoE2';
const POB_BRANCH = 'dev';

export const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'tree';
export const pobTreeUrl = (version) =>
  `https://raw.githubusercontent.com/${POB_REPO}/${POB_BRANCH}/src/TreeData/${encodeURIComponent(version)}/tree.json`;

export async function listPobVersions() {
  const r = await fetch(`https://api.github.com/repos/${POB_REPO}/contents/src/TreeData?ref=${POB_BRANCH}`, {
    headers: { 'User-Agent': 'loom-tree-ingest', Accept: 'application/vnd.github+json' },
  });
  if (!r.ok) throw new Error(`GitHub said ${r.status} listing tree versions`);
  const items = await r.json();
  return items
    .filter((i) => i.type === 'dir' && /^\d+_\d+/.test(i.name))
    .map((i) => i.name)
    .sort((a, b) => {
      const pa = a.split('_').map(Number), pb = b.split('_').map(Number);
      return pb[0] - pa[0] || pb[1] - pa[1];
    });
}

export async function fetchText(url) {
  if (!/^https:\/\//i.test(url)) throw new Error('Only https:// URLs are fetched');
  const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (loom-tree-ingest)' }, redirect: 'follow' });
  if (!r.ok) throw new Error(`Fetch failed: ${r.status} ${r.statusText}`);
  return await r.text();
}

// ---------- parsing ----------

function matchForward(text, start) {
  let depth = 0, inStr = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inStr) {
      if (c === '\\') i++;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === '{' || c === '[') depth++;
    else if (c === '}' || c === ']') { depth--; if (depth === 0) return i; }
  }
  return -1;
}

// Pull JSON objects that own a "nodes" key out of HTML / JS bundles.
export function extractJsonBlobs(text) {
  const out = [], tried = new Set();
  const re = /"nodes"\s*:\s*[\[{]/g;
  let m;
  while ((m = re.exec(text)) && out.length < 5) {
    let depth = 0, i = m.index - 1;
    for (; i >= 0 && m.index - i < 400000; i--) {
      const c = text[i];
      if (c === '}' || c === ']') depth++;
      else if (c === '{' || c === '[') { if (depth === 0) break; depth--; }
    }
    if (i < 0 || text[i] !== '{' || tried.has(i)) continue;
    tried.add(i);
    const end = matchForward(text, i);
    if (end < 0) continue;
    try { out.push(JSON.parse(text.slice(i, end + 1))); re.lastIndex = end; } catch { /* not JSON, move on */ }
  }
  return out;
}

export function parseTreeText(text) {
  const t = text.replace(/^﻿/, '').trim();
  try { return JSON.parse(t); } catch { /* fall through */ }
  const blobs = extractJsonBlobs(t);
  if (blobs.length) return blobs.sort((a, b) => size(b.nodes) - size(a.nodes))[0];
  throw new Error('No tree JSON found in that source (not JSON, and no embedded object with a "nodes" key). Save the site\'s tree data file and import that instead.');
}

const size = (v) => (v && typeof v === 'object' ? Object.keys(v).length : 0);

function findRoot(raw, depth = 0) {
  if (!raw || typeof raw !== 'object' || depth > 4) return null;
  if (Array.isArray(raw)) {
    if (raw.length >= 20 && raw.every((n) => n && typeof n === 'object')) return { nodes: raw };
    return null;
  }
  if (size(raw.nodes) >= 20) return raw;
  for (const k of Object.keys(raw)) {
    const r = findRoot(raw[k], depth + 1);
    if (r) return r;
  }
  return null;
}

const first = (...vals) => vals.find((v) => v !== undefined && v !== null);
const asLines = (v) => {
  if (Array.isArray(v)) return v.map((s) => (typeof s === 'string' ? s : s?.text ?? s?.description ?? '')).filter(Boolean);
  if (typeof v === 'string') return v.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  return [];
};

function linkIds(n) {
  const out = [];
  for (const key of ['connections', 'out', 'in', 'neighbours', 'neighbors', 'links', 'adj']) {
    const v = n[key];
    if (!Array.isArray(v)) continue;
    for (const c of v) {
      const id = c && typeof c === 'object' ? first(c.id, c.to, c.node, c.skill) : c;
      if (id !== undefined && id !== null) out.push(String(id));
    }
  }
  return out;
}

function kindOf(n) {
  const t = String(first(n.kind, n.type, n.nodeType, '')).toLowerCase();
  if (n.isKeystone || n.ks || t === 'keystone') return 'keystone';
  if (n.isAscendancyStart || t === 'ascstart') return 'ascStart';
  if (n.classesStart || n.isClassStart || (n.classStartIndex !== undefined && n.classStartIndex !== null) || t === 'start' || t === 'classstart') return 'start';
  if (n.isJewelSocket || n.isSocket || t === 'socket' || t === 'jewel') return 'socket';
  if (n.isNotable || n.not || t === 'notable') return 'notable';
  if (n.isMastery || n.m || t === 'mastery') return 'mastery';
  if (n.isAttribute || t === 'attribute') return 'attribute';
  return 'small';
}

export function normaliseTree(raw, meta = {}) {
  if (raw?.format === FORMAT) return { ...raw, ...clean(meta) };
  const root = findRoot(raw);
  if (!root) throw new Error('Could not find a "nodes" collection in that data.');

  const groups = root.groups || {};
  const k = root.constants || {};
  const radii = k.orbitRadii || [];
  const perOrbit = k.skillsPerOrbit || [];
  const angles = k.orbitAnglesByOrbit || null;

  const entries = Array.isArray(root.nodes) ? root.nodes.map((n, i) => [String(first(n.skill, n.id, n.hash, n.nodeId, i)), n]) : Object.entries(root.nodes);

  const groupFor = (n, id) => {
    if (n.group === undefined || n.group === null) return null;
    const cands = [groups[n.group], groups[n.group - 1]].filter(Boolean);
    return cands.find((g) => Array.isArray(g.nodes) && g.nodes.some((x) => String(x) === id)) || cands[0] || null;
  };
  const posOf = (n, id) => {
    if (Number.isFinite(n.x) && Number.isFinite(n.y)) return [n.x, n.y];
    const g = groupFor(n, id);
    if (!g || !Number.isFinite(g.x)) return null;
    const o = n.orbit ?? 0, oi = n.orbitIndex ?? 0;
    const r = radii[o] ?? 0;
    const a = angles?.[o]?.[oi] ?? (2 * Math.PI * oi) / (perOrbit[o] || 1);
    return [g.x + r * Math.sin(a), g.y - r * Math.cos(a)];
  };

  const nodes = new Map();
  for (const [key, n] of entries) {
    if (!n || typeof n !== 'object') continue;
    const id = String(first(n.skill, n.id, n.hash, n.nodeId, key));
    const stats = asLines(first(n.stats, n.sd, n.mods, n.description));
    if (n.isOnlyImage && !stats.length) continue; // decoration
    const pos = posOf(n, id);
    if (!pos) continue;
    const node = {
      id,
      name: String(first(n.name, n.dn, n.label, '')).trim(),
      kind: kindOf(n),
      stats,
      x: Math.round(pos[0]),
      y: Math.round(pos[1]),
      _links: linkIds(n),
    };
    const asc = first(n.ascendancyName, n.ascendancy, n.asc);
    if (asc) node.asc = String(asc);
    if (Array.isArray(n.classesStart)) node.starts = n.classesStart.map(String);
    if (Array.isArray(n.starts)) node.starts = n.starts.map(String);
    if (n.flavourText) node.flavour = String(n.flavourText).replace(/\\n/g, '\n'); // some exports escape their line breaks
    if (Array.isArray(n.options) && n.options.length) node.options = n.options.map((o) => ({ name: o.name, stats: asLines(o.stats) }));
    nodes.set(id, node);
  }
  if (nodes.size < 20) throw new Error(`Only ${nodes.size} positioned nodes found; this does not look like a full passive tree.`);

  // top-level edge lists, if the source keeps them separately
  for (const e of [].concat(root.edges || [], root.links || [])) {
    const a = String(first(e.from, e.source, e[0], '')), b = String(first(e.to, e.target, e[1], ''));
    if (nodes.has(a) && nodes.has(b)) nodes.get(a)._links.push(b);
  }
  // symmetric adjacency
  const adj = new Map([...nodes.keys()].map((id) => [id, new Set()]));
  for (const n of nodes.values()) for (const o of n._links) {
    if (o !== n.id && nodes.has(o)) { adj.get(n.id).add(o); adj.get(o).add(n.id); }
  }
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const list = [];
  for (const n of nodes.values()) {
    delete n._links;
    n.adj = [...adj.get(n.id)];
    minX = Math.min(minX, n.x); maxX = Math.max(maxX, n.x);
    minY = Math.min(minY, n.y); maxY = Math.max(maxY, n.y);
    list.push(n);
  }

  const classes = (Array.isArray(root.classes) ? root.classes : [])
    .map((c) => ({ name: String(c.name ?? c.id ?? ''), ascendancies: (c.ascendancies || []).map((a) => String(a.name ?? a.id ?? a)) }))
    .filter((c) => c.name);
  if (!classes.length) {
    const names = new Set(list.flatMap((n) => n.starts || []));
    for (const name of names) classes.push({ name, ascendancies: [] });
  }

  const label = meta.label || root.tree || 'Passive tree';
  return {
    format: FORMAT,
    id: meta.id || slug(label),
    label,
    era: meta.era === 'one' ? 'one' : 'pre',
    source: meta.source || '',
    importedAt: new Date().toISOString(),
    classes,
    nodes: list,
    bounds: { minX, minY, maxX, maxY },
    counts: {
      nodes: list.length,
      notables: list.filter((n) => n.kind === 'notable').length,
      keystones: list.filter((n) => n.kind === 'keystone').length,
    },
  };
}

const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== ''));

// What the analyst is told about a set of allocated nodes.
export function summariseAllocation(tree, alloc = {}) {
  const byId = new Map(tree.nodes.map((n) => [n.id, n]));
  const picked = (alloc.allocated || []).map((id) => byId.get(String(id))).filter(Boolean);
  const named = (kind) => picked.filter((n) => n.kind === kind && !n.asc).map((n) => ({ name: n.name, stats: n.stats }));
  const small = new Map();
  for (const n of picked) {
    if (n.asc || n.kind === 'keystone' || n.kind === 'notable') continue;
    for (const s of n.stats) small.set(s, (small.get(s) || 0) + 1);
  }
  return {
    tree: tree.label,
    era: tree.era,
    class: alloc.cls || null,
    ascendancy: alloc.asc || null,
    points: picked.filter((n) => n.kind !== 'start' && n.kind !== 'ascStart').length,
    keystones: named('keystone'),
    notables: named('notable'),
    ascendancyNodes: picked.filter((n) => n.asc && n.kind !== 'ascStart').map((n) => ({ name: n.name, stats: n.stats })),
    jewelSockets: picked.filter((n) => n.kind === 'socket').length,
    smallPassives: [...small.entries()].sort((a, b) => b[1] - a[1]).map(([stat, count]) => `${count}x ${stat}`),
  };
}
