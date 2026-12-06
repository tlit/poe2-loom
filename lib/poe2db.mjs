// poe2db.tw fetching, era stamping, and the Codex: the build's skills, supports and uniques as tooltip
// cards. The page links any mention of a Codex name to its poe2db page and shows the card on hover.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const DATA = path.resolve(process.env.LOOM_DATA || path.join(ROOT, 'data'));
export const CACHE = path.join(DATA, 'poe2db');
export const CODEX = path.join(DATA, 'codex.json');
export const ICONS = path.join(DATA, 'codex-icons');
export const BASE = 'https://poe2db.tw/us/';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const MAX_AGE_H = 12;

export const slugName = (name) => name.trim().replace(/\s+/g, '_');
export const fileName = (name) => `${slugName(name).replace(/[^A-Za-z0-9_.'-]/g, '-')}.txt`;
const verKey = (v) => { const m = String(v).match(/^(\d+)\.(\d+)\.(\d+)([a-z]?)/); return m ? [Number(m[1]), Number(m[2]), Number(m[3]), m[4] || ''] : [0, 0, 0, '']; };
export const verCmp = (a, b) => { const x = verKey(a), y = verKey(b); for (let i = 0; i < 4; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1; return 0; };

export async function get(name) {
  const r = await fetch(BASE + encodeURI(slugName(name)), { headers: { 'User-Agent': UA, 'Accept-Language': 'en' }, redirect: 'follow' });
  if (r.status === 404) throw new Error(`poe2db has no page called "${slugName(name)}". Check the exact in-game name (spaces become underscores).`);
  if (!r.ok) throw new Error(`poe2db answered ${r.status} for ${slugName(name)}`);
  return await r.text();
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', times: '×' };
const unent = (s) => s
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m);

export function toText(html) {
  let s = html.replace(/<(script|style|noscript|svg|head)\b[\s\S]*?<\/\1>/gi, ' ');
  const main = s.search(/<main\b|id="mw-content-text"|class="page-content/i);
  if (main > 0) s = s.slice(s.indexOf('>', main) + 1);
  s = unent(s.replace(/<li\b[^>]*>/gi, '\n- ').replace(/<\/(td|th)>/gi, ' | ').replace(/<(br|\/p|\/div|\/tr|\/h[1-6]|\/li|\/table|hr)\b[^>]*>/gi, '\n').replace(/<h[1-6]\b[^>]*>/gi, '\n## ')
    .replace(/<[^>]+>/g, ''));
  const out = [];
  for (const line of s.split('\n')) {
    const t = line.replace(/[ \t ]+/g, ' ').replace(/( \| )+$/, '').trim();
    if (!t || t === '-' || t === '|' || /^[\w-]*">$/.test(t)) continue;
    if (out[out.length - 1] !== t) out.push(t);
  }
  return out.join('\n');
}

// Live and upcoming versions, read from the home page's version list.
export async function status({ refresh = false } = {}) {
  const stamp = path.join(CACHE, 'status.json');
  try { const s = JSON.parse(fs.readFileSync(stamp, 'utf8')); if (!refresh && Date.now() - s.at < 3600e3) return s; } catch { /* fetch */ }
  const html = await get('');
  const upcoming = new Set();
  for (const m of html.matchAll(/Version_(\d+\.\d+\.\d+[a-z]?)"[^>]*>\s*Starts in/g)) upcoming.add(m[1]);
  const all = [...new Set([...html.matchAll(/Version_(\d+\.\d+\.\d+[a-z]?)/g)].map((m) => m[1]))].sort(verCmp).reverse();
  const live = all.find((v) => !upcoming.has(v)) || 'unknown';
  const s = { at: Date.now(), live, upcoming: [...upcoming], era: verCmp(live, '1.0.0') >= 0 ? 'one' : 'pre', versions: all.slice(0, 14) };
  fs.mkdirSync(CACHE, { recursive: true });
  fs.writeFileSync(stamp, JSON.stringify(s), 'utf8');
  return s;
}

export const eraLabel = (s) => (s.era === 'one' ? `1.0 ERA (live ${s.live})` : `PRE-1.0 (live ${s.live}${s.upcoming.length ? `; ${s.upcoming.join(', ')} not released yet` : ''})`);

// A page as text, cached per era. `html` is set only when the page was fetched just now.
export async function page(name, { force = false, refresh = false } = {}) {
  const s = await status({ refresh });
  const file = path.join(CACHE, s.era, fileName(name));
  if (!force && fs.existsSync(file) && Date.now() - fs.statSync(file).mtimeMs < MAX_AGE_H * 3600e3) return { text: fs.readFileSync(file, 'utf8'), file, s, cached: true };
  const html = await get(name);
  const text = `# poe2db: ${slugName(name)}\n# source: ${BASE}${slugName(name)}\n# fetched: ${new Date().toISOString()}\n# stats on this page are: ${eraLabel(s)}\n\n${toText(html)}`;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, 'utf8');
  return { text, file, s, cached: false, html };
}

// ---------- the Codex ----------
// Card lines are { c, t }: c is prop | req | sep | desc | mod | implicit | qhead | quality | flavour | note.
// In t, rolled values are wrapped in {{ }} so the page can colour them.
const inner = (s) => unent(s.replace(/<span class="ndash">([^<]*)<\/span>/g, '$1').replace(/<span class=['"]mod-value['"]>([^<]*)<\/span>/g, '{{$1}}')
  .replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')).replace(/[ 	 ]+/g, ' ').trim();
const LINE_CLASS = { property: 'prop', requirements: 'req', separator: 'sep', secDescrText: 'desc', explicitMod: 'mod', implicitMod: 'implicit',
  enchantMod: 'implicit', runeMod: 'implicit', 'quality-text': 'qhead', qualityMod: 'quality', secondaryQualityMod: 'quality', FlavourText: 'flavour', 'default fst-italic': 'note' };

// One tooltip block. A page can hold several (the gem, the buff it grants, a keyword note): parseCard picks.
function parseBlock(html, start, end) {
  let stop = end;
  for (const mark of ['<div class="itemboximage">', '<div   class="card', '<table']) { const i = html.indexOf(mark, start + 30); if (i > 0 && i < stop) stop = i; }
  const block = html.slice(start, stop);
  const cls = block.match(/class="newItemPopup ([^"]*)"/)[1];

  if (/keywordPopups/i.test(cls)) {
    const full = html.slice(start, end);
    const name = inner(full.match(/card-header">([\s\S]*?)<\/h5>/)?.[1] || '');
    const body = inner(full.match(/keyword-body">([\s\S]*?)<\/div>\s*<\/div>/)?.[1] || '');
    if (!name || !body) return null;
    return { name, type: 'Mechanic', kind: 'mechanic', rank: 4, lines: body.split('\n').map((t) => t.trim()).filter(Boolean).map((t) => ({ c: 'desc', t })).slice(0, 14) };
  }

  const names = [...block.matchAll(/<div class="itemName[^"]*">\s*<span class="lc">([\s\S]*?)<\/span>\s*<\/div>/g)].map((m) => inner(m[1]));
  if (!names[0]) return null;
  const lines = [], seen = new Set();
  for (const m of block.matchAll(/<div class="(property|requirements|separator|secDescrText|explicitMod|implicitMod|enchantMod|runeMod|quality-text|qualityMod|secondaryQualityMod|FlavourText|default fst-italic)">([\s\S]*?)<\/div>/g)) {
    const c = LINE_CLASS[m[1]];
    if (c === 'sep') { if (lines.length && lines[lines.length - 1].c !== 'sep') lines.push({ c }); continue; }
    if (c === 'note' || /class="secondary collapse"/.test(m[2])) continue; // boilerplate, hidden engine stats
    for (const t of inner(m[2]).split('\n').map((x) => x.trim()).filter(Boolean)) {
      if (/^[a-z0-9_+%]+$/.test(t) || seen.has(t)) continue; // raw stat ids, repeats
      seen.add(t); lines.push({ c, t });
    }
  }
  while (lines.length && lines[lines.length - 1].c === 'sep') lines.pop();
  if (!lines.length) return null;
  const type = names[1] || '';
  const gem = /GemPopup/.test(cls), asc = /ascendancy/i.test(cls);
  const kind = /UniquePopup/.test(cls) ? 'unique' : gem && type ? (/^Support/i.test(type) ? 'support' : 'skill') : gem || asc ? 'mechanic' : 'item';
  const rank = kind === 'unique' || (gem && type) ? 5 : asc ? 2 : gem ? 1 : 3; // a gem block with no type line is the buff, not the thing
  const near = html.slice(start, Math.min(end, stop + 900));
  const icon = near.match(/<img[^>]*class="gemSkill"[^>]*src="([^"]+)"/)?.[1] || near.match(/class="itemboximage">[\s\S]*?<img[^>]*src="([^"]+)"/)?.[1] || null;
  return { name: names[0], type: type || (asc ? 'Ascendancy' : gem ? 'Effect' : ''), kind, rank, lines: lines.slice(0, 40), iconUrl: icon };
}

export function parseCard(html, wanted = '') {
  const starts = [...html.matchAll(/<div class="newItemPopup (?!text-start)/g)].map((m) => m.index).slice(0, 8);
  const want = wanted.replace(/_/g, ' ').trim().toLowerCase();
  let best = null;
  starts.forEach((start, i) => {
    const next = html.indexOf('<div class="newItemPopup', start + 30);
    const card = parseBlock(html, start, next > 0 ? next : start + 20000);
    if (!card) return;
    card.score = card.rank + (card.name.toLowerCase() === want ? 10 : 0) - i * 0.01;
    if (!best || card.score > best.score) best = card;
  });
  return best;
}

export const readCodex = () => { try { return JSON.parse(fs.readFileSync(CODEX, 'utf8')); } catch { return { version: 1, entries: {} }; } };
export function writeCodex(codex) {
  const sorted = Object.fromEntries(Object.entries(codex.entries).sort(([a], [b]) => a.localeCompare(b)));
  fs.writeFileSync(CODEX, JSON.stringify({ version: 1, entries: sorted }, null, 1), 'utf8');
}

// Fetch a page now, save its era-stamped text snapshot, and file its card in the Codex.
export async function snapshot(name, codex) {
  const p = await page(name, { force: true });
  const slug = slugName(name);
  const card = parseCard(p.html, slug);
  if (!card) return { p, slug, card: null };
  const prev = codex.entries[slug] || {};
  let icon = prev.icon || null;
  if (card.iconUrl) {
    try {
      const r = await fetch(card.iconUrl, { headers: { 'User-Agent': UA } });
      if (r.ok) {
        const file = `${slug.replace(/[^A-Za-z0-9_-]/g, '-')}${path.extname(new URL(card.iconUrl).pathname) || '.webp'}`;
        fs.mkdirSync(ICONS, { recursive: true });
        fs.writeFileSync(path.join(ICONS, file), Buffer.from(await r.arrayBuffer()));
        icon = `/codex-icons/${file}`;
      }
    } catch { /* the card works without its icon */ }
  }
  codex.entries[slug] = {
    name: card.name.toLowerCase() === slug.replace(/_/g, ' ').toLowerCase() ? card.name : slug.replace(/_/g, ' '), slug, url: BASE + encodeURI(slug), kind: card.kind, icon,
    eras: { ...prev.eras, [p.s.era]: { version: p.s.live, fetched: new Date().toISOString(), type: card.type, lines: card.lines } },
  };
  return { p, slug, card };
}
