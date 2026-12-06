#!/usr/bin/env node
// Search imported passive trees by keyword, so advice names real nodes and real stat wording.
//
//   node tools/tree-search.mjs "shock" "lightning damage" "energy shield"
//   node tools/tree-search.mjs --era one "herald"        (only 1.0 trees; --era pre for today's)
//   node tools/tree-search.mjs --tree 0-5-live-pob2 "armour break"
//   node tools/tree-search.mjs --list                    (which trees are imported)
//
// For each keyword: how many nodes carry it, the keystones and notables that do,
// and the small-passive stat lines with counts.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const TREES = path.join(path.resolve(process.env.LOOM_DATA || path.join(ROOT, 'data')), 'trees');
const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args.splice(i, 2)[1] : undefined; };
const has = (name) => { const i = args.indexOf(`--${name}`); if (i >= 0) args.splice(i, 1); return i >= 0; };

const era = flag('era'), only = flag('tree'), limit = Number(flag('limit') || 14), list = has('list');
const trees = (fs.existsSync(TREES) ? fs.readdirSync(TREES) : []).filter((f) => f.endsWith('.json'))
  .map((f) => JSON.parse(fs.readFileSync(path.join(TREES, f), 'utf8')))
  .filter((t) => (!era || t.era === era) && (!only || t.id === only));

if (list || !args.length) {
  console.log(trees.length ? trees.map((t) => `${t.id}  [${t.era === 'one' ? '1.0' : 'today'}]  ${t.label}  (${t.counts.nodes} nodes, from ${t.source})`).join('\n') : 'No trees imported. Use tools/tree-ingest.mjs.');
  process.exit(0);
}
if (!trees.length) { console.log('No matching tree is imported.'); process.exit(0); }

for (const t of trees) {
  console.log(`\n=== ${t.label} [${t.era === 'one' ? '1.0' : 'today'}] ===`);
  for (const term of args) {
    const q = term.toLowerCase();
    const hits = t.nodes.filter((n) => n.name.toLowerCase().includes(q) || n.stats.some((s) => s.toLowerCase().includes(q)));
    const main = hits.filter((n) => !n.asc);
    console.log(`\n# "${term}": ${hits.length} nodes (${main.filter((n) => n.kind === 'keystone').length} keystones, ${main.filter((n) => n.kind === 'notable').length} notables, ${hits.filter((n) => n.asc).length} ascendancy)`);
    const show = (title, nodes) => {
      if (!nodes.length) return;
      console.log(`  ${title}:`);
      nodes.slice(0, limit).forEach((n) => console.log(`   - ${n.name}${n.asc ? ` (${n.asc})` : ''}: ${n.stats.join(' / ')}`));
      if (nodes.length > limit) console.log(`   … and ${nodes.length - limit} more (raise --limit)`);
    };
    show('Keystones', main.filter((n) => n.kind === 'keystone'));
    show('Notables', main.filter((n) => n.kind === 'notable'));
    show('Ascendancy', hits.filter((n) => n.asc));
    const small = new Map();
    for (const n of main) if (n.kind !== 'keystone' && n.kind !== 'notable') for (const s of n.stats) if (s.toLowerCase().includes(q)) small.set(s, (small.get(s) || 0) + 1);
    const lines = [...small.entries()].sort((a, b) => b[1] - a[1]);
    if (lines.length) {
      console.log('  Small passives:');
      lines.slice(0, limit).forEach(([s, c]) => console.log(`   - ${c}x ${s}`));
    }
  }
}
