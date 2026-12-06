#!/usr/bin/env node
// Import a passive tree into data/trees/ in Loom's normalised shape.
//
//   node tools/tree-ingest.mjs --list-pob
//   node tools/tree-ingest.mjs --pob 0_5 --label "0.5 (live)" --era pre
//   node tools/tree-ingest.mjs https://example.com/tree.json --label "1.0" --era one
//   node tools/tree-ingest.mjs C:\path\to\saved-tree.json --label "1.0" --era one
//
// --era is "pre" (the game today) or "one" (1.0). The running app picks the new tree up live.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normaliseTree, parseTreeText, fetchText, pobTreeUrl, listPobVersions, slug } from '../lib/tree.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const TREES = path.join(path.resolve(process.env.LOOM_DATA || path.join(ROOT, 'data')), 'trees');

const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args.splice(i, 2)[1] : undefined; };
const has = (name) => { const i = args.indexOf(`--${name}`); if (i >= 0) args.splice(i, 1); return i >= 0; };

async function main() {
  if (has('list-pob')) { console.log((await listPobVersions()).join('\n')); return; }
  const pob = flag('pob');
  const label = flag('label');
  const era = flag('era') || 'pre';
  const src = pob ? pobTreeUrl(pob) : args[0];
  if (!src) throw new Error('Give a URL, a file path, or --pob <version>. See the header of this file.');

  const text = /^https?:\/\//i.test(src) ? await fetchText(src) : fs.readFileSync(src, 'utf8');
  const finalLabel = label || (pob ? pob.replace('_', '.') : path.basename(src).replace(/\.\w+$/, ''));
  const tree = normaliseTree(parseTreeText(text), { label: finalLabel, id: slug(finalLabel), era, source: src });

  fs.mkdirSync(TREES, { recursive: true });
  const file = path.join(TREES, `${tree.id}.json`);
  fs.writeFileSync(file, JSON.stringify(tree), 'utf8');
  console.log(`Imported "${tree.label}" (${tree.era}): ${tree.counts.nodes} nodes, ${tree.counts.notables} notables, ${tree.counts.keystones} keystones, ${tree.classes.length} classes -> ${file}`);
}
// Set the exit code and let Node finish on its own: exiting mid-fetch trips a libuv assertion on Windows.
main().catch((e) => { console.error(`tree-ingest: ${e.message}`); process.exitCode = 1; });
