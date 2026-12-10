#!/usr/bin/env node
// Illustrated report of an ordinary Guild round (fresh builds, no seed, no revision): standings with the six score
// axes, then a step-through of each build's Flow chart with the critics' problems as red notes (wrong fact-checks
// flagged) and what they praised as gold notes, ending on the scores and the critics' own words.
//
//   node tools/guild-round-report.mjs --round 4 [--only a,b] [--rechart] [--no-chart] [--no-shots]
//
// 1. Chart: one agent run per build turns the build and its critiques into a Flow graph. Cached in
//    rounds/NNN/roundchart-<persona>.json.
// 2. Shots: tools/flowshots.mjs draws each graph in a sandbox Loom and photographs it and every note.
// 3. Site: rounds/NNN/site/ (index.html from tools/guild-round.html, shots/*.webp).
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
if (!N || !fs.existsSync(DIR)) { console.error('Give --round N.'); process.exit(1); }

const files = fs.readdirSync(DIR);
const builds = files.filter((f) => /^build-.+\.json$/.test(f)).map((f) => readJson(path.join(DIR, f), null)).filter((b) => b?.build && (!ONLY.length || ONLY.includes(b.persona)));
const critiques = files.filter((f) => /^critique-.+\.json$/.test(f)).map((f) => readJson(path.join(DIR, f), null)).filter((c) => c?.reviews);
const meta = readJson(path.join(DIR, 'round.json'), {}), learned = readJson(path.join(DIR, 'learn.json'), {});
const persona = Object.fromEntries((readJson(G.personas, { personas: [] }).personas || []).map((p) => [p.id, p]));
const reviewsOf = (b) => critiques.flatMap((c) => c.reviews.filter((r) => r.build === b.id).map((r) => ({ ...r, critic: c.personaName, criticId: c.persona, kind: c.kind })));
const chartFile = (b) => path.join(DIR, `roundchart-${b.persona}.json`);

// ---------- 1. chart ----------
const SCHEMA = `{
  "nodes": [{ "id": "kebab-case", "label": "exact in-game name or short name", "type": "skill|support|gear|passive|ascendancy|mechanic|resource|defence|payoff", "era": "one", "confidence": "solid|likely|speculative", "summary": "under 90 characters", "detail": ["tooltip lines"], "supports": ["support names in socket order, skill nodes only"] }],
  "edges": [{ "from": "id", "to": "id", "kind": "enables|scales|triggers|converts|sustains|requires|conflicts", "label": "at most four words" }],
  "groups": [{ "id": "kebab", "label": "two to four words", "note": "", "nodes": ["ids"] }],
  "bugs": [{ "title": "at most five words", "detail": "two sentences, naming who raised it", "severity": "high|medium|low", "factcheck": false, "by": ["critic names"], "nodes": ["one to three node ids"] }],
  "praise": [{ "title": "at most five words", "detail": "what the critics liked and why it works, naming who", "value": "high|medium|low", "by": ["critic names"], "nodes": ["one to three node ids"] }]
}`;
const prompt = (b, reviews) => `You are charting one Path of Exile 2 build for an illustrated report, in Loom's Flow chart format. Read nothing else; everything is below.

The Guild's personas each invented a 1.0 build for this round's brief and critiqued the others'. This build is by ${b.personaName}.
The brief: ${meta.theme || '(none)'}

# The build
${JSON.stringify(b.build)}

# What the other personas said about it
${JSON.stringify(reviews)}

# Task
1. Draw the build: 8 to 18 nodes, edges pointing the way power flows, ending in one or two "payoff" nodes. Put supports in each skill's "supports" list, not as nodes.
2. Add 2 to 4 groups (the engine, defences, and so on), each node in at most one group.
3. "bugs": the four to six most important problems, merging the critics' criticisms and their "wrong" fact-checks (set factcheck true on those). Rank by how much they change the build. When something is missing, add a node for it with confidence "speculative" and the word "missing" in its summary, so the note has something to point at.
4. "praise": two or three things the critics praised most, each tied to the nodes that carry it.
Titles are short and plain: they are written on the chart in crayon.

Reply with ONE JSON object, nothing before or after:
${SCHEMA}`;

async function chart() {
  const agent = resolveAgent(opt('agent', readJson(path.join(ROOT, 'data', 'settings.json'), {}).agent || 'auto'));
  if (agent === 'paste') throw new Error('Charting needs Claude Code or Codex.');
  const jobs = builds.filter((b) => args.includes('--rechart') || !fs.existsSync(chartFile(b)));
  log(`charting ${jobs.length} build(s)`);
  let i = 0;
  await Promise.all(Array.from({ length: 5 }, async () => {
    while (i < jobs.length) {
      const b = jobs[i++], t0 = Date.now();
      const reviews = reviewsOf(b).map((r) => ({ critic: r.critic, overall: r.overall, plaudits: r.plaudits, criticisms: r.criticisms, factcheck: (r.factcheck || []).filter((f) => f.verdict === 'wrong') }));
      let r, v; // a chart run now and then returns JSON that does not parse: try once more before giving up
      for (let t = 0; t < 2 && !v?.nodes; t++) { r = await runAgent(agent, { cwd: ROOT, prompt: prompt(b, reviews), tools: ['Read'], onEvent: () => {} }); v = extractJson(r.text); }
      if (!v?.nodes) { fs.writeFileSync(chartFile(b).replace(/\.json$/, '.raw.txt'), r.text || r.stderr || '', 'utf8'); log(`  ${b.persona}: no chart`); continue; }
      writeJson(chartFile(b), v);
      log(`  ${b.persona}: ${v.bugs?.length || 0} bugs, ${v.praise?.length || 0} praise, ${Math.round((Date.now() - t0) / 1000)}s${r.cost ? `, $${r.cost.toFixed(2)}` : ''}`);
    }
  }));
}

// ---------- 2. shots ----------
async function shots() {
  return withFlow({ shots: path.join(SITE, 'shots') }, async (f) => {
    const out = {};
    for (const b of builds) {
      const c = readJson(chartFile(b), null);
      if (!c) continue;
      const ids = new Set(c.nodes.map((n) => n.id)), keep = (l) => (l || []).filter((x) => ids.has(x));
      const ok = await f.draw({
        title: b.build.title, verdict: b.build.pitch || '', nodes: c.nodes,
        edges: (c.edges || []).filter((e) => ids.has(e.from) && ids.has(e.to)),
        groups: (c.groups || []).map((g) => ({ ...g, nodes: keep(g.nodes) })).filter((g) => g.nodes.length >= 2),
        gaps: (c.bugs || []).map((x) => ({ title: x.title, detail: x.detail, severity: x.severity, status: 'open', nodes: keep(x.nodes) })),
        untapped: (c.praise || []).map((x) => ({ title: x.title, detail: x.detail, value: x.value, status: 'open', ideas: [], nodes: keep(x.nodes) })),
      });
      if (!ok) { log(`  ${b.persona}: the page did not pick up the chart`); continue; }
      const o = out[b.persona] = { chart: await f.whole(`${b.persona}-chart`), bugs: [], praise: [] };
      for (const n of await f.notes()) {
        const [kind, k] = String(n.id).split(':');
        if (kind === 'gap') o.bugs[Number(k)] = await f.closeup(`${b.persona}-bug${k}`, n);
        if (kind === 'untapped') o.praise[Number(k)] = await f.closeup(`${b.persona}-praise${k}`, n);
      }
      log(`  ${b.persona}: chart, ${o.bugs.filter(Boolean).length} red and ${o.praise.filter(Boolean).length} gold close-up(s)`);
    }
    return out;
  });
}

// ---------- 3. site ----------
function site(pics) {
  const st = standings(builds, critiques);
  const data = {
    generated: new Date().toLocaleString('en-GB'), round: N, theme: meta.theme || '', title: opt('title', ''), learned,
    lessons: readJson(G.lessons, { lessons: [] }).lessons, critics: critiques.length,
    builds: builds.map((b) => {
      const s = st.find((y) => y.id === b.id) || {}, c = readJson(chartFile(b), { bugs: [], praise: [] }), p = pics[b.persona] || {};
      const rv = reviewsOf(b);
      return {
        id: b.persona, persona: b.personaName, kind: b.kind, group: persona[b.persona]?.group || '', inspiredBy: persona[b.persona]?.inspiredBy || '', ascendancy: b.build.ascendancy || '', ascendancyPath: b.build.ascendancyPath || [],
        title: b.build.title, pitch: b.build.pitch, cls: `${String(b.build.class || '').split(/[.(]/)[0].trim()}, ${String(b.build.ascendancy || '').split(/[.(,]/)[0].trim()}`,
        inCharacter: b.build.inCharacter || '', score: s.mean, streamer: s.streamer, noob: s.noob, axes: s.axes || {},
        wrong: rv.reduce((n, r) => n + (r.factcheck || []).filter((f) => f.verdict === 'wrong').length, 0),
        voices: rv.filter((r) => r.comment).map((r) => ({ critic: r.critic, kind: r.kind, overall: r.overall, comment: r.comment })),
        chart: p.chart || null,
        bugs: (c.bugs || []).map((y, k) => ({ ...y, shot: p.bugs?.[k] || null })),
        praise: (c.praise || []).map((y, k) => ({ ...y, shot: p.praise?.[k] || null })),
      };
    }).sort((a, b) => (b.score ?? 0) - (a.score ?? 0)),
  };
  const tpl = fs.readFileSync(path.join(ROOT, 'tools', 'guild-round.html'), 'utf8');
  fs.mkdirSync(SITE, { recursive: true });
  fs.writeFileSync(path.join(SITE, 'index.html'), tpl.replace('/*DATA*/null', JSON.stringify(data).replace(/</g, '\\u003c')), 'utf8');
  log(`site: ${path.relative(ROOT, path.join(SITE, 'index.html'))}`);
}

if (!args.includes('--no-chart')) await chart();
const picsFile = path.join(SITE, 'shots.json');
const pics = args.includes('--no-shots') ? readJson(picsFile, {}) : await shots();
fs.mkdirSync(SITE, { recursive: true });
writeJson(picsFile, pics);
site(pics);
