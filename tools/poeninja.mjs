#!/usr/bin/env node
// poe.ninja (PoE2 builds): which leagues exist, what era each one is, what is popular,
// and ready-made filtered links for the things only the site itself can show.
//
//   node tools/poeninja.mjs leagues                 every main league, its kind, size, age and passive-tree era
//   node tools/poeninja.mjs leagues --all           also private and finished leagues
//   node tools/poeninja.mjs meta [league]           ascendancy popularity and trend (default: the reference league)
//   node tools/poeninja.mjs link [league] --class Stormweaver --skills "Spark,Orb of Storms" --items "..." --keystones "..." --sort dps
//
// What this can and cannot do:
//   * Open data (used here): the league list, per-league character counts, ascendancy shares and trends.
//   * NOT available to scripts: the build search itself (skill, support, item and passive-node combinations
//     among top players). poe.ninja serves that from a protected endpoint behind bot verification. Do not
//     try to get round it. Use `link` to produce the exact filtered page, and have the player open it and
//     paste a screenshot onto the board (or read it for you).
//
// Reading the leagues:
//   * era comes from a local ledger (data/poeninja/leagues-seen.json): each league is stamped with the game
//     version live when this tool first saw it. Seen under 0.x = PRE-1.0. (On 2026-12-06 the site itself
//     listed Forbidden Rites on "PassiveTree-0.5".) A pre-1.0 league's popularity says nothing certain
//     about 1.0, where balance changes are announced.
//   * trade softcore challenge league = the reference meta (largest, richest gear).
//   * HC = same patch, survivors only: good evidence for defences, weak for peak damage.
//   * SSF = no trading: shows what is achievable self-found; uniques are rarer.
//   * Standard = permanent league with legacy items from older patches: not evidence for current balance.
//   * Private (PLnnnn) and event leagues = small samples, often with house rules.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CACHE = path.join(path.resolve(process.env.LOOM_DATA || path.join(ROOT, 'data')), 'poeninja');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const TTL = 30 * 60e3;

const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args.splice(i, 2)[1] : undefined; };
const has = (name) => { const i = args.indexOf(`--${name}`); if (i >= 0) args.splice(i, 1); return i >= 0; };
const all = has('all'), refresh = has('refresh');
const filters = Object.fromEntries(['class', 'skills', 'allskills', 'items', 'uniqueitems', 'keystones', 'passives', 'anointed', 'sort', 'timemachine'].map((k) => [k, flag(k)]).filter(([, v]) => v));
const [cmd, ...rest] = args;

async function cached(key, url, parse) {
  const file = path.join(CACHE, `${key}.json`);
  try { const c = JSON.parse(fs.readFileSync(file, 'utf8')); if (!refresh && Date.now() - c.at < TTL) return c.data; } catch { /* fetch */ }
  const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'en' } });
  if (!r.ok) throw new Error(`poe.ninja answered ${r.status} for ${url}`);
  const data = parse(await r.text());
  fs.mkdirSync(CACHE, { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ at: Date.now(), data }), 'utf8');
  return data;
}

function kindOf(l) {
  if (l.category === 2) return 'private';
  if (l.category === 1) return l.hardcore ? 'permanent HC' : 'permanent (Standard)';
  const n = l.leagueName;
  if (/qualifier|event|race/i.test(n)) return 'event';
  const ssf = /\bSSF\b/i.test(n);
  return `${l.hardcore ? 'HC ' : ''}${ssf ? 'SSF ' : ''}challenge${!l.hardcore && !ssf ? ' (trade softcore)' : ''}`;
}

// Era ledger. poe.ninja's league pages are behind bot verification, so the era of a league is
// worked out locally instead: the first time a league is seen, it is stamped with the game version
// that was live at that moment (asked of poe2db). A league first seen under 0.x is PRE-1.0 for good.
const LEDGER = path.join(CACHE, 'leagues-seen.json');
function liveVersion() {
  const stamp = path.join(path.dirname(CACHE), 'poe2db', 'status.json');
  const read = () => { try { const s = JSON.parse(fs.readFileSync(stamp, 'utf8')); return Date.now() - s.at < 6 * 3600e3 ? s.live : null; } catch { return null; } };
  let v = read();
  if (!v) { try { execFileSync(process.execPath, [path.join(ROOT, 'tools', 'poe2db.mjs'), 'status', '--refresh'], { stdio: 'ignore', timeout: 30000 }); } catch { /* offline */ } v = read(); }
  return v || 'unknown';
}
function stampLeagues(list) {
  let seen = {};
  try { seen = JSON.parse(fs.readFileSync(LEDGER, 'utf8')); } catch { /* first run */ }
  const fresh = list.filter((l) => !seen[l.leagueUrl]);
  if (fresh.length) {
    const live = liveVersion(), today = new Date().toISOString().slice(0, 10);
    for (const l of fresh) seen[l.leagueUrl] = { name: l.leagueName, firstSeen: today, liveVersion: l.active ? live : 'finished before first seen' };
    fs.mkdirSync(CACHE, { recursive: true });
    fs.writeFileSync(LEDGER, JSON.stringify(seen, null, 1), 'utf8');
  }
  for (const l of list) Object.assign(l, { firstSeen: seen[l.leagueUrl].firstSeen, patch: seen[l.leagueUrl].liveVersion });
}
const eraOf = (l) => {
  if (l.category === 1) return 'LEGACY MIX (permanent league)';
  const m = String(l.patch).match(/^(\d+)\./);
  return !m ? 'era unknown' : Number(m[1]) >= 1 ? '1.0 ERA' : 'PRE-1.0';
};

async function leagues() {
  const idx = await cached('build-index', 'https://poe.ninja/poe2/api/data/build-index-state', JSON.parse);
  const list = idx.leagueBuilds.map((l) => ({ ...l, kind: kindOf(l), active: l.status === 0 }));
  const main = list.filter((l) => l.active && l.category !== 2);
  stampLeagues(list);
  return { list, main };
}

// The league to read for "what do strong players run": the newest-era, biggest active trade softcore challenge league.
function reference(main) {
  const cands = main.filter((l) => l.kind.includes('trade softcore'));
  const rank = (l) => (eraOf(l) === '1.0 ERA' ? 1 : 0);
  return cands.sort((x, y) => rank(y) - rank(x) || String(y.firstSeen).localeCompare(String(x.firstSeen)) || (y.total || 0) - (x.total || 0))[0] || main[0];
}

try {
  const { list, main } = await leagues();
  const ref = reference(main);
  const find = (name) => !name ? ref : list.find((l) => l.leagueUrl === name.toLowerCase() || l.leagueName.toLowerCase() === name.toLowerCase()) || (() => { throw new Error(`No league "${name}". Run "leagues" to see the url names.`); })();

  if (cmd === 'leagues' || !cmd) {
    console.log('url | name | kind | characters | era | patch live when first seen');
    for (const l of main) console.log(`${l.leagueUrl} | ${l.leagueName} | ${l.kind} | ${l.total ?? '?'} | ${eraOf(l)} | ${l.patch} (${l.firstSeen})${l === ref ? '   <- reference league' : ''}`);
    const eras = new Set(main.map(eraOf));
    console.log(`
${eras.has('1.0 ERA') ? 'A 1.0-era league is being tracked: use it for 1.0 questions, and treat PRE-1.0 leagues as history.' : 'No 1.0-era league is tracked yet. Everything here is PRE-1.0 evidence: fine for how the game plays today, only a hint for 1.0.'}`);
    if (all) {
      const others = list.filter((l) => !main.includes(l));
      console.log(`\nOther leagues (${others.length}): private, event or finished. Small samples; not used for meta.`);
      for (const l of others) console.log(`${l.leagueUrl} | ${l.leagueName} | ${l.kind} | ${l.total ?? '?'} | ${l.active ? 'active' : 'finished or winding down'}`);
    } else console.log(`(${list.length - main.length} private, event or finished leagues hidden; --all shows them)`);
  } else if (cmd === 'meta') {
    const l = find(rest[0]);
    console.log(`# ${l.leagueName}: ${l.kind}, ${l.total} characters, ${eraOf(l)} (patch ${l.patch} when first seen)`);
    if (!l.statistics?.length) console.log('poe.ninja publishes no class breakdown for this league in its open index.');
    for (const s of l.statistics || []) console.log(`${s.percentage.toFixed(1).padStart(5)}%  ${s.trend > 0 ? 'rising ' : s.trend < 0 ? 'falling' : 'steady '}  ${s.class}`);
    console.log('\nShares are of all indexed characters, not only the strongest. For skill, support, item and node combinations among top players, make a filtered link with the "link" command.');
  } else if (cmd === 'link') {
    const l = find(rest[0]);
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(filters)) q.set(k, v.split(',').map((s) => s.trim()).filter(Boolean).join(','));
    console.log(`https://poe.ninja/poe2/builds/${l.leagueUrl}${[...q].length ? `?${q}` : ''}`);
    console.log(`(${l.leagueName}: ${l.kind}, ${eraOf(l)}. Open it, sort by DPS or level, and screenshot the skills, items and keystones panels onto the board.)`);
  } else throw new Error(`Unknown command "${cmd}". Commands: leagues, meta, link.`);
} catch (e) {
  console.error(`poeninja: ${e.message}`);
  process.exitCode = 1;
}
