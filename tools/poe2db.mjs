#!/usr/bin/env node
// poe2db.tw lookups that always say which era the data belongs to.
//
//   node tools/poe2db.mjs status                      live game version, upcoming version, which era the site shows
//   node tools/poe2db.mjs page Spark                  a page as text: top of page + its version history
//   node tools/poe2db.mjs page Spark --grep "Projectile" [--full] [--refresh]
//   node tools/poe2db.mjs v1 --grep "minion"          search the 1.0.0 page (dev statements about 1.0)
//   node tools/poe2db.mjs patch 0.5.5                 a patch-notes page (Version_0.5.5)
//   node tools/poe2db.mjs snap Spark "Orb of Storms"  save era-stamped snapshots (do this for the build's skills before 1.0 lands)
//   node tools/poe2db.mjs snap --all                    re-snapshot everything in the Codex (run again once 1.0 is live)
//   node tools/poe2db.mjs codex | forget "Name"         list the Codex, or drop an entry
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
import { ROOT, CACHE, status as readStatus, page as readPage, eraLabel, fileName, readCodex, writeCodex, snapshot } from '../lib/poe2db.mjs';

const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args.splice(i, 2)[1] : undefined; };
const has = (name) => { const i = args.indexOf(`--${name}`); if (i >= 0) args.splice(i, 1); return i >= 0; };
const grep = flag('grep'), full = has('full'), refresh = has('refresh'), all = has('all');
const [cmd, ...rest] = args;
const status = () => readStatus({ refresh });
const page = (name) => readPage(name, { force: refresh, refresh });
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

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
    // Saves the era-stamped text snapshot and files the tooltip card in the Codex (data/codex.json),
    // which is what makes the page link the name and show its card on hover.
    const codex = readCodex();
    const list = rest.length ? rest : all ? Object.values(codex.entries).map((e) => e.name) : null;
    if (!list || !list.length) throw new Error('Name one or more pages to snapshot, or use --all to re-snapshot everything in the Codex.');
    let n = 0;
    for (const name of list) {
      if (n++) await pause(700); // be gentle with the site
      try {
        const r = await snapshot(name, codex);
        const era = r.p.s.era === 'one' ? '1.0' : 'pre-1.0';
        console.log(r.card ? `saved ${era} snapshot (${r.p.s.live}): ${r.card.name} [${r.card.kind}] -> Codex` : `saved ${era} text snapshot of ${name}, but the page has no item card, so it is not in the Codex`);
        writeCodex(codex);
      } catch (e) { console.log(`skipped ${name}: ${e.message}`); }
    }
  } else if (cmd === 'codex') {
    const codex = readCodex();
    const es = Object.values(codex.entries);
    if (!es.length) console.log('The Codex is empty. Use: snap "Name" ...');
    for (const e of es) console.log(`${e.name}  [${e.kind}]  ${Object.entries(e.eras).map(([k, v]) => `${k === 'one' ? '1.0' : 'pre-1.0'} @ ${v.version}`).join(', ')}  ${e.url}`);
  } else if (cmd === 'forget') {
    const codex = readCodex();
    for (const name of rest) {
      const key = Object.keys(codex.entries).find((k) => k.toLowerCase() === name.trim().replace(/\s+/g, '_').toLowerCase());
      if (key) { delete codex.entries[key]; console.log(`removed ${key} from the Codex (its text snapshots are kept)`); } else console.log(`${name} is not in the Codex`);
    }
    writeCodex(codex);
  } else if (cmd === 'diff') {
    const name = rest.join(' ');
    const read = (era) => { try { return fs.readFileSync(path.join(CACHE, era, fileName(name)), 'utf8').split('\n').filter((l) => !l.startsWith('#')); } catch { return null; } };
    const pre = read('pre'), one = read('one');
    if (!pre || !one) throw new Error(`Need both snapshots of "${name}". Have: ${pre ? 'pre-1.0' : ''}${pre && one ? ' and ' : ''}${one ? '1.0' : ''}${!pre && !one ? 'neither' : ''}. Run "snap ${name}" in each era (a 1.0 snapshot is only possible once poe2db's live version is 1.0).`);
    const a = new Set(pre), b = new Set(one);
    const gone = pre.filter((l) => !b.has(l)), added = one.filter((l) => !a.has(l));
    console.log(`# ${name}: pre-1.0 -> 1.0\n${gone.length || added.length ? '' : 'No differences.\n'}${gone.map((l) => `- ${l}`).join('\n')}\n${added.map((l) => `+ ${l}`).join('\n')}`);
  } else throw new Error(`Unknown command "${cmd}". Commands: status, page, v1, patch, snap, codex, forget, diff.`);
} catch (e) {
  console.error(`poe2db: ${e.message}`);
  process.exitCode = 1;
}
