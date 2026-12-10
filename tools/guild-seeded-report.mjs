#!/usr/bin/env node
// Illustrated report of a seeded Guild round (tools/guild.mjs round --seed <id>, then compare --guide <file>):
// the seed screenshots, how close each completed build came to the full guide, and a step-through of each build's
// Flow chart with the critics' and the judge's problems as red notes and its ideas beyond the guide as gold notes.
//
//   node tools/guild-seeded-report.mjs --round 3 [--only a,b] [--rechart] [--no-shots]
//
// 1. Chart: one agent run per build turns the build, its critiques and the judge's comparison into a Flow graph
//    whose "From the screenshots" group rings what the seed gave. Cached in rounds/NNN/seedchart-<persona>.json.
// 2. Shots: tools/flowshots.mjs draws each graph in a sandbox Loom and photographs it and every note.
// 3. Site: rounds/NNN/site/ (index.html from tools/guild-seeded.html, seed/*.png, shots/*.webp).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runAgent, resolveAgent } from '../lib/agents.mjs';
import { guildPaths, readJson, writeJson, extractJson, standings } from '../lib/guild.mjs';
import { withFlow } from './flowshots.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const G = guildPaths(ROOT);
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const N = Number(opt('round', 0)), ONLY = opt('only', '').split(',').filter(Boolean);
const DIR = path.join(G.rounds, String(N).padStart(3, '0')), SITE = path.join(DIR, 'site');
const log = (...a) => console.log(`[${new Date().toLocaleTimeString('en-GB')}]`, ...a);
if (!N || !fs.existsSync(DIR)) { console.error('Give --round N of a seeded round.'); process.exit(1); }

const files = fs.readdirSync(DIR);
const builds = files.filter((f) => /^build-.+\.json$/.test(f)).map((f) => readJson(path.join(DIR, f), null)).filter((b) => b?.build && (!ONLY.length || ONLY.includes(b.persona)));
const critiques = files.filter((f) => /^critique-.+\.json$/.test(f)).map((f) => readJson(path.join(DIR, f), null)).filter((c) => c?.reviews);
const meta = readJson(path.join(DIR, 'round.json'), {}), learned = readJson(path.join(DIR, 'learn.json'), {}), cmp = readJson(path.join(DIR, 'compare.json'), null);
if (!cmp) { console.error('This round has no compare.json: run tools/guild.mjs compare first.'); process.exit(1); }
const seedDir = path.join(G.dir, 'seeds', meta.seed || ''), seed = readJson(path.join(seedDir, 'seed.json'), { images: [] });
const persona = Object.fromEntries((readJson(G.personas, { personas: [] }).personas || []).map((p) => [p.id, p]));

// ---------- 1. chart ----------
const SCHEMA = `{
  "nodes": [{ "id": "kebab-case", "label": "exact in-game name or short name", "type": "skill|support|gear|passive|ascendancy|mechanic|resource|defence|payoff", "era": "one", "confidence": "solid|likely|speculative", "summary": "under 90 characters", "detail": ["tooltip lines"], "supports": ["support names in socket order, skill nodes only"] }],
  "edges": [{ "from": "id", "to": "id", "kind": "enables|scales|triggers|converts|sustains|requires|conflicts", "label": "at most four words" }],
  "groups": [{ "id": "from-screenshots", "label": "From the screenshots", "note": "what the seed gave", "nodes": ["ids"] }, { "id": "kebab", "label": "two to four words", "note": "", "nodes": ["ids"] }],
  "bugs": [{ "title": "at most five words", "detail": "two sentences, naming who raised it", "severity": "high|medium|low", "source": "critics|guide|both", "factcheck": false, "nodes": ["one to three node ids"] }],
  "beyond": [{ "title": "at most five words", "detail": "what the build does that the guide does not, and why it may be worth testing", "value": "high|medium|low", "nodes": ["one to three node ids"] }]
}`;
const prompt = (b, x, reviews) => `You are charting one Path of Exile 2 build for an illustrated report, in Loom's Flow chart format. Read nothing else; everything is below.

Every builder was given the same few screenshots from part of a published guide and completed the rest. This build is by ${b.personaName}.

# The build
${JSON.stringify(b.build)}

# What the other personas said about it
${JSON.stringify(reviews)}

# The judge's comparison with the full guide
${JSON.stringify(x)}

# Task
1. Draw the build: 8 to 18 nodes, edges pointing the way power flows, ending in one or two "payoff" nodes. Put supports in each skill's "supports" list, not as nodes.
2. The first group is always "From the screenshots" (id from-screenshots) and rings the nodes that came straight from the screenshots (the build's "fromScreenshots"). Add 1 to 3 more groups, each node in at most one group.
3. "bugs": the four to six most important problems, merging the critics' criticisms and fact-checks with the judge's "missed" and its "worse" divergences. When something the guide has is missing, add a node for it with confidence "speculative" and the word "missing" in its summary, so the note has something to point at.
4. "beyond": up to three ideas from the judge's "beyond", each tied to the nodes that carry it.
Titles are short and plain: they are written on the chart in crayon.

Reply with ONE JSON object, nothing before or after:
${SCHEMA}`;

async function chart() {
  const agent = resolveAgent(opt('agent', readJson(path.join(ROOT, 'data', 'settings.json'), {}).agent || 'auto'));
  if (agent === 'paste') throw new Error('Charting needs Claude Code or Codex.');
  const jobs = builds.filter((b) => args.includes('--rechart') || !fs.existsSync(path.join(DIR, `seedchart-${b.persona}.json`)));
  log(`charting ${jobs.length} build(s)`);
  let i = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (i < jobs.length) {
      const b = jobs[i++], t0 = Date.now();
      const x = (cmp.results || []).find((r) => r.build === b.id) || {};
      const reviews = critiques.flatMap((c) => c.reviews.filter((r) => r.build === b.id).map((r) => ({ critic: c.personaName, overall: r.overall, criticisms: r.criticisms, factcheck: (r.factcheck || []).filter((f) => f.verdict === 'wrong') })));
      let r, v; // a chart run now and then returns JSON that does not parse: try once more before giving up
      for (let t = 0; t < 2 && !v?.nodes; t++) { r = await runAgent(agent, { cwd: ROOT, prompt: prompt(b, x, reviews), tools: ['Read'], onEvent: () => {} }); v = extractJson(r.text); }
      if (!v?.nodes) { fs.writeFileSync(path.join(DIR, `seedchart-${b.persona}.raw.txt`), r.text || r.stderr || '', 'utf8'); log(`  ${b.persona}: no chart`); continue; }
      writeJson(path.join(DIR, `seedchart-${b.persona}.json`), v);
      log(`  ${b.persona}: ${v.bugs?.length || 0} bugs, ${v.beyond?.length || 0} beyond, ${Math.round((Date.now() - t0) / 1000)}s${r.cost ? `, $${r.cost.toFixed(2)}` : ''}`);
    }
  }));
}

// ---------- 2. shots ----------
async function shots() {
  return withFlow({ shots: path.join(SITE, 'shots') }, async (f) => {
    const out = {};
    for (const b of builds) {
      const c = readJson(path.join(DIR, `seedchart-${b.persona}.json`), null);
      if (!c) continue;
      const ids = new Set(c.nodes.map((n) => n.id)), keep = (l) => (l || []).filter((x) => ids.has(x));
      const ok = await f.draw({
        title: b.build.title, verdict: b.build.pitch || '', nodes: c.nodes,
        edges: (c.edges || []).filter((e) => ids.has(e.from) && ids.has(e.to)),
        groups: (c.groups || []).map((g) => ({ ...g, nodes: keep(g.nodes) })).filter((g) => g.nodes.length >= 2),
        gaps: (c.bugs || []).map((x) => ({ title: x.title, detail: x.detail, severity: x.severity, status: 'open', nodes: keep(x.nodes) })),
        untapped: (c.beyond || []).map((x) => ({ title: x.title, detail: x.detail, value: x.value, status: 'open', ideas: [], nodes: keep(x.nodes) })),
      });
      if (!ok) { log(`  ${b.persona}: the page did not pick up the chart`); continue; }
      const o = out[b.persona] = { chart: await f.whole(`${b.persona}-chart`), bugs: [], beyond: [] };
      for (const n of await f.notes()) {
        const [kind, k] = String(n.id).split(':');
        if (kind === 'gap') o.bugs[Number(k)] = await f.closeup(`${b.persona}-bug${k}`, n);
        if (kind === 'untapped') o.beyond[Number(k)] = await f.closeup(`${b.persona}-beyond${k}`, n);
      }
      const seedIds = keep((c.groups || []).find((g) => g.id === 'from-screenshots')?.nodes);
      if (seedIds.length) o.seed = await f.cards(`${b.persona}-seed`, seedIds);
      log(`  ${b.persona}: chart, ${o.bugs.filter(Boolean).length} bug and ${o.beyond.filter(Boolean).length} gold close-up(s)`);
    }
    return out;
  });
}

// ---------- 3. site ----------
function site(pics) {
  const st = standings(builds, critiques);
  fs.mkdirSync(path.join(SITE, 'seed'), { recursive: true });
  const seedImgs = (seed.images || []).map((f) => { fs.copyFileSync(path.join(seedDir, f), path.join(SITE, 'seed', f)); return `seed/${f}`; });
  const data = {
    generated: new Date().toLocaleString('en-GB'), round: N, seed: { name: seed.name, source: seed.source, images: seedImgs },
    guide: { title: 'Hollow Form Whirling Assault Martial Artist (Maxroll, 0.5.5)', url: 'https://maxroll.gg/poe2/build-guides/hollow-form-whirling-assault-martial-artist-build-guide' },
    summary: cmp.summary, best: cmp.best, guideGaps: cmp.guideGaps || [], learned, lessons: readJson(G.lessons, { lessons: [] }).lessons,
    builds: builds.map((b) => {
      const x = (cmp.results || []).find((r) => r.build === b.id) || {}, s = st.find((y) => y.id === b.id) || {};
      const c = readJson(path.join(DIR, `seedchart-${b.persona}.json`), { bugs: [], beyond: [] }), p = pics[b.persona] || {};
      return {
        id: b.persona, persona: b.personaName, kind: b.kind, inspiredBy: persona[b.persona]?.inspiredBy || '',
        title: b.build.title, pitch: b.build.pitch, cls: `${String(b.build.class || '').split(/[.(]/)[0].trim()}, ${String(b.build.ascendancy || '').split(/[.(,]/)[0].trim()}`,
        playstyle: b.build.playstyle || '', inCharacter: b.build.inCharacter || '', fromScreenshots: b.build.fromScreenshots || [],
        score: s.mean, alignment: x.alignment, potential: x.potential, why: x.why, matched: x.matched || [], diverged: x.diverged || [], missed: x.missed || [],
        chart: p.chart || null, seedShot: p.seed || null,
        bugs: (c.bugs || []).map((y, k) => ({ ...y, shot: p.bugs?.[k] || null })),
        beyond: (c.beyond || []).map((y, k) => ({ ...y, shot: p.beyond?.[k] || null })),
      };
    }).sort((a, b) => (b.alignment ?? 0) - (a.alignment ?? 0) || (b.score ?? 0) - (a.score ?? 0)),
  };
  const tpl = fs.readFileSync(path.join(ROOT, 'tools', 'guild-seeded.html'), 'utf8');
  fs.writeFileSync(path.join(SITE, 'index.html'), tpl.replace('/*DATA*/null', JSON.stringify(data).replace(/</g, '\\u003c')), 'utf8');
  log(`site: ${path.relative(ROOT, path.join(SITE, 'index.html'))}`);
}

if (!args.includes('--no-chart')) await chart();
const picsFile = path.join(SITE, 'shots.json');
const pics = args.includes('--no-shots') ? readJson(picsFile, {}) : await shots();
writeJson(picsFile, pics);
site(pics);
