#!/usr/bin/env node
// poe2db.tw lookups that always say which era the data belongs to.
//
//   node tools/poe2db.mjs status                      live game version, upcoming version, which era the site shows
//   node tools/poe2db.mjs page Spark                  a page as text: top of page + its version history
//   node tools/poe2db.mjs page Spark --grep "Projectile" [--full] [--refresh]
//   node tools/poe2db.mjs v1 --grep "minion"          search the 1.0.0 page (dev statements about 1.0)
//   node tools/poe2db.mjs patch 0.5.5                 a patch-notes page (Version_0.5.5)
//   node tools/poe2db.mjs snap Spark "Orb of Storms"  save era-stamped snapshots (do this for the build's skills before 1.0 lands)
//   node tools/poe2db.mjs diff Spark                  pre-1.0 snapshot vs the 1.0 snapshot, once both exist
//
// How the eras work:
//   * A page's stats are whatever the LIVE game version is when fetched. `status` reports it. While live is
//     0.x the stats are PRE-1.0. After launch the same URLs show 1.0 data.
//   * Every fetch is cached under data/poe2db/<pre|one>/ with the live version in its header, so pre-1.0
//     snapshots survive the launch and can be diffed against 1.0.
//   * "Version history" rows on a page are matched by keyword, so some are unrelated. A 1.0.0 row dated
//     before launch is a developer statement, not shipped data.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CACHE = path.join(path.resolve(process.env.LOOM_DATA || path.join(ROOT, 'data')), 'poe2db');
const BASE = 'https://poe2db.tw/us/';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const MAX_AGE_H = 12;

const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args.splice(i, 2)[1] : undefined; };
const has = (name) => { const i = args.indexOf(`--${name}`); if (i >= 0) args.splice(i, 1); return i >= 0; };
const grep = flag('grep'), full = has('full'), refresh = has('refresh');
const [cmd, ...rest] = args;

const slugName = (name) => name.trim().replace(/\s+/g, '_');
const fileName = (name) => `${slugName(name).replace(/[^A-Za-z0-9_.'-]/g, '-')}.txt`;
const verKey = (v) => { const m = String(v).match(/^(\d+)\.(\d+)\.(\d+)([a-z]?)/); return m ? [Number(m[1]), Number(m[2]), Number(m[3]), m[4] || ''] : [0, 0, 0, '']; };
const verCmp = (a, b) => { const x = verKey(a), y = verKey(b); for (let i = 0; i < 4; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1; return 0; };

async function get(name) {
  const r = await fetch(BASE + encodeURI(slugName(name)), { headers: { 'User-Agent': UA, 'Accept-Language': 'en' }, redirect: 'follow' });
  if (r.status === 404) throw new Error(`poe2db has no page called "${slugName(name)}". Check the exact in-game name (spaces become underscores).`);
  if (!r.ok) throw new Error(`poe2db answered ${r.status} for ${slugName(name)}`);
  return await r.text();
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', times: '×' };
function toText(html) {
  let s = html.replace(/<(script|style|noscript|svg|head)\b[\s\S]*?<\/\1>/gi, ' ');
  const main = s.search(/<main\b|id="mw-content-text"|class="page-content/i);
  if (main > 0) s = s.slice(s.indexOf('>', main) + 1);
  s = s.replace(/<li\b[^>]*>/gi, '\n- ').replace(/<\/(td|th)>/gi, ' | ').replace(/<(br|\/p|\/div|\/tr|\/h[1-6]|\/li|\/table|hr)\b[^>]*>/gi, '\n').replace(/<h[1-6]\b[^>]*>/gi, '\n## ')
    .replace(/<[^>]+>/g, '')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m);
  const out = [];
  for (const line of s.split('\n')) {
    const t = line.replace(/[ \t ]+/g, ' ').replace(/( \| )+$/, '').trim();
    if (!t || t === '-' || t === '|' || /^[\w-]*">$/.test(t)) continue;
    if (out[out.length - 1] !== t) out.push(t);
  }
  return out.join('\n');
}

// Live and upcoming versions, read from the home page's version list.
async function status() {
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

const eraLabel = (s) => (s.era === 'one' ? `1.0 ERA (live ${s.live})` : `PRE-1.0 (live ${s.live}${s.upcoming.length ? `; ${s.upcoming.join(', ')} not released yet` : ''})`);

async function page(name, { force = refresh } = {}) {
  const s = await status();
  const file = path.join(CACHE, s.era, fileName(name));
  if (!force && fs.existsSync(file) && Date.now() - fs.statSync(file).mtimeMs < MAX_AGE_H * 3600e3) return { text: fs.readFileSync(file, 'utf8'), file, s, cached: true };
  const body = toText(await get(name));
  const text = `# poe2db: ${slugName(name)}\n# source: ${BASE}${slugName(name)}\n# fetched: ${new Date().toISOString()}\n# stats on this page are: ${eraLabel(s)}\n\n${body}`;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, 'utf8');
  return { text, file, s, cached: false };
}

function show(text, { head = 110 } = {}) {
  const lines = text.split('\n');
  if (grep) {
    const q = grep.toLowerCase();
    const hits = lines.filter((l, i) => i < 5 || l.toLowerCase().includes(q));
    return hits.length > 5 ? hits.join('\n') : `${lines.slice(0, 5).join('\n')}\n(no lines match "${grep}")`;
  }
  if (full || lines.length <= head + 20) return text;
  const vh = lines.findIndex((l) => /^(## )?Version history/i.test(l));
  let out = lines.slice(0, head).join('\n') + `\n… (${lines.length - head} more lines; use --full or --grep)`;
  if (vh >= head) {
    const rows = lines.slice(vh, vh + 40).map((l) => (/^1\.\d+\.\d+/.test(l) ? `[1.0] ${l}` : l));
    out += `\n\n${rows.join('\n')}\n(Version history is matched by keyword, so some rows are unrelated. A 1.0.0 row before launch is a developer statement.)`;
  }
  return out;
}

try {
  if (cmd === 'status' || !cmd) {
    const s = await status();
    console.log(`poe2db live game version: ${s.live}\nupcoming (not released): ${s.upcoming.join(', ') || 'none listed'}\npage stats are currently: ${eraLabel(s)}\nrecent versions: ${s.versions.join(', ')}`);
    const snaps = (era) => { try { return fs.readdirSync(path.join(CACHE, era)).length; } catch { return 0; } };
    console.log(`snapshots held: ${snaps('pre')} pre-1.0, ${snaps('one')} 1.0  (in ${CACHE})`);
  } else if (cmd === 'page') {
    if (!rest[0]) throw new Error('Which page? e.g. page Spark');
    const p = await page(rest.join(' '));
    console.log(show(p.text));
  } else if (cmd === 'v1') {
    const p = await page('Version_1.0.0');
    const s = p.s;
    console.log(`# What is known about 1.0.0. ${s.era === 'one' ? 'Live.' : 'NOT RELEASED YET: these are developer statements and summaries, not shipped numbers.'}`);
    console.log(show(p.text, { head: 400 }));
  } else if (cmd === 'patch') {
    console.log(show((await page(`Version_${rest[0]}`)).text, { head: 400 }));
  } else if (cmd === 'snap') {
    if (!rest.length) throw new Error('Name one or more pages to snapshot.');
    for (const name of rest) {
      try { const p = await page(name, { force: true }); console.log(`saved ${p.s.era === 'one' ? '1.0' : 'pre-1.0'} snapshot (${p.s.live}): ${path.relative(ROOT, p.file)}`); }
      catch (e) { console.log(`skipped ${name}: ${e.message}`); }
    }
  } else if (cmd === 'diff') {
    const name = rest.join(' ');
    const read = (era) => { try { return fs.readFileSync(path.join(CACHE, era, fileName(name)), 'utf8').split('\n').filter((l) => !l.startsWith('#')); } catch { return null; } };
    const pre = read('pre'), one = read('one');
    if (!pre || !one) throw new Error(`Need both snapshots of "${name}". Have: ${pre ? 'pre-1.0' : ''}${pre && one ? ' and ' : ''}${one ? '1.0' : ''}${!pre && !one ? 'neither' : ''}. Run "snap ${name}" in each era (a 1.0 snapshot is only possible once poe2db's live version is 1.0).`);
    const a = new Set(pre), b = new Set(one);
    const gone = pre.filter((l) => !b.has(l)), added = one.filter((l) => !a.has(l));
    console.log(`# ${name}: pre-1.0 -> 1.0\n${gone.length || added.length ? '' : 'No differences.\n'}${gone.map((l) => `- ${l}`).join('\n')}\n${added.map((l) => `+ ${l}`).join('\n')}`);
  } else throw new Error(`Unknown command "${cmd}". Commands: status, page, v1, patch, snap, diff.`);
} catch (e) {
  console.error(`poe2db: ${e.message}`);
  process.exitCode = 1;
}
