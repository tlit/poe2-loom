#!/usr/bin/env node
// The Guild: persona agents invent PoE2 builds, critique each other's, and a chronicler distils the
// feedback into lessons that the next round reads. Runs headless through Loom's own agent runner
// (Claude Code or Codex, as chosen in data/settings.json or with --agent).
//
//   node tools/guild.mjs personas                       list the personas (data/guild/personas.json)
//   node tools/guild.mjs round [opts]                   forge -> critique -> learn, as a new round
//       --only a,b        builders to run (default: every persona not marked off)
//       --critics a,b     critics to run (default: every persona)
//       --team name       builders and critics from a roster in personas.json "teams" (e.g. council)
//       --relay           a relay round: each builder starts one build, which then passes along the team
//                         (Spark, Scaffold, Armour, Finish; --legs N to shorten), then critique and learn
//       --revise          builders revise their last build using its feedback, instead of inventing a new one
//       --theme "text"    a theme for new builds ("next" uses the chronicler's suggested theme)
//       --parallel N      agents at once (default 4)    --timeout MIN  per agent (default 20)
//       --agent claude|codex
//   node tools/guild.mjs forge|critique|learn --round N [opts]   run or re-run one stage of a round
//       --seed id         seeded round: every builder completes the screenshots in data/guild/seeds/<id>/
//   node tools/guild.mjs compare --round N --guide file   judge a seeded round's builds against the full guide
//   node tools/guild.mjs report [N]                     print a round's report (default: latest)
//   node tools/guild.mjs lessons                        print what the Guild has learned
//   node tools/guild.mjs promote N/persona              make that build a Loom variant (then press Analyse)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runAgent, resolveAgent, stopChild } from '../lib/agents.mjs';
import { guildPaths, readJson, writeJson, extractJson, forgePrompt, relayPrompt, RELAY_LEGS, comparePrompt, critiquePrompt, learnPrompt, mergeLessons, renderLessons, standings, promoteBuild, SCORE_AXES } from '../lib/guild.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const G = guildPaths(ROOT);
const DATA = path.join(ROOT, 'data');
const BUILD_TOOLS = ['Read', 'Glob', 'Grep', 'WebSearch', 'WebFetch', 'Bash(node tools/tree-search.mjs:*)', 'Bash(node tools/poe2db.mjs:*)', 'Bash(node tools/poeninja.mjs:*)'];
const CRITIC_TOOLS = ['Read', 'Glob', 'Grep', 'WebSearch', 'Bash(node tools/tree-search.mjs:*)', 'Bash(node tools/poe2db.mjs:*)'];
const LEARN_TOOLS = ['Read', 'Grep'];

// ---------- args ----------
const argv = process.argv.slice(2);
const cmd = argv[0] && !argv[0].startsWith('--') ? argv.shift() : 'help';
const flag = (name) => argv.includes(`--${name}`);
const opt = (name, d) => { const i = argv.indexOf(`--${name}`); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d; };
const list = (name) => (opt(name, '') || '').split(',').map((s) => s.trim()).filter(Boolean);
const BOOL = ['revise', 'verbose', 'relay'];
const positional = argv.filter((a, i) => !a.startsWith('--') && !(i > 0 && argv[i - 1].startsWith('--') && !BOOL.includes(argv[i - 1].slice(2))));

// ---------- state ----------
const personas = () => (readJson(G.personas, { personas: [] }).personas || []).filter((p) => !p.off);
const persona = (id) => personas().find((p) => p.id === id);
// --team <name>: a named roster in personas.json "teams" ({ builders: [ids], critics: [ids] }), such as the council.
const team = (role) => { const name = opt('team', ''); if (!name) return []; const t = readJson(G.personas, {}).teams?.[name]; if (!t) { console.error(`No team "${name}" in personas.json.`); process.exit(1); } return t[role] || []; };
const lessons = () => readJson(G.lessons, { lessons: [] });
const pad = (n) => String(n).padStart(3, '0');
const roundDir = (n) => path.join(G.rounds, pad(n));
const roundNums = () => (fs.existsSync(G.rounds) ? fs.readdirSync(G.rounds).filter((d) => /^\d{3}$/.test(d)).map(Number).sort((a, b) => a - b) : []);
const latest = () => roundNums().pop() || 0;
const log = (...a) => console.log(`[${new Date().toLocaleTimeString('en-GB')}]`, ...a);

function readRound(n) {
  const dir = roundDir(n);
  const files = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
  const builds = files.filter((f) => /^build-.+\.json$/.test(f)).map((f) => readJson(path.join(dir, f), null)).filter((b) => b?.build);
  const critiques = files.filter((f) => /^critique-.+\.json$/.test(f)).map((f) => readJson(path.join(dir, f), null)).filter((c) => c?.reviews);
  return { dir, builds, critiques, learned: readJson(path.join(dir, 'learn.json'), null), meta: readJson(path.join(dir, 'round.json'), {}) };
}

// What the player already has: the main build and every non-Guild variant.
function playerBuilds() {
  const out = [];
  const add = (dir, label) => {
    const b = readJson(path.join(dir, 'board.json'), null); if (!b) return;
    const a = readJson(path.join(dir, 'analysis.json'), null);
    out.push(`${label}: "${b.name || 'Untitled'}"${a?.verdict ? `: ${String(a.verdict).split('\n')[0].slice(0, 300)}` : ''}`);
  };
  add(DATA, 'Main build');
  const vdir = path.join(DATA, 'variants');
  for (const id of fs.existsSync(vdir) ? fs.readdirSync(vdir) : []) if (!id.startsWith('guild-')) add(path.join(vdir, id), `Variant ${id}`);
  return out;
}
function earlierGuildBuilds(upTo) {
  return roundNums().filter((n) => n < upTo).flatMap((n) => readRound(n).builds.map((b) => `Guild round ${n}, ${b.personaName}: "${b.build.title}": ${String(b.build.engine || b.build.pitch || '').slice(0, 200)}`));
}

// ---------- running agents ----------
let agent;
function pickAgent() {
  const choice = opt('agent', readJson(path.join(DATA, 'settings.json'), {}).agent || 'auto');
  agent = resolveAgent(choice);
  if (agent === 'paste') { console.error('The Guild needs Claude Code or Codex installed and signed in (copy-and-paste mode cannot run agents).'); process.exit(1); }
  log(`agent: ${agent}`);
}

async function ask(label, prompt, tools, rawFile, images = []) {
  const minutes = Number(opt('timeout', 20));
  let child = null, timedOut = false;
  const timer = setTimeout(() => { timedOut = true; stopChild(child); }, minutes * 60000);
  const t0 = Date.now();
  let lookups = 0;
  const r = await runAgent(agent, { cwd: ROOT, prompt, tools, images, onChild: (c) => { child = c; }, onEvent: (ev) => { if (ev.type === 'tool') { lookups++; if (flag('verbose')) log(`  ${label}: ${ev.text}`); } } });
  clearTimeout(timer);
  const secs = Math.round((Date.now() - t0) / 1000);
  const parsed = extractJson(r.text) || (r.allText || []).map(extractJson).filter(Boolean).pop();
  if (!parsed) {
    fs.writeFileSync(rawFile, `${timedOut ? `TIMED OUT after ${minutes} min\n` : ''}${r.isError ? `ERROR\n${r.stderr || ''}\n` : ''}${r.text || ''}`, 'utf8');
    log(`  ${label}: no JSON (${timedOut ? 'timed out' : r.isError ? 'error' : 'unparseable'}) after ${secs}s; raw reply in ${path.relative(ROOT, rawFile)}`);
    return null;
  }
  log(`  ${label}: done in ${secs}s, ${lookups} lookups${r.cost ? `, $${r.cost.toFixed(2)}` : ''}`);
  return { value: parsed, secs, lookups, cost: r.cost || 0 };
}

async function pool(items, n, fn) {
  const out = []; let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]); } }));
  return out;
}

// A seed: data/guild/seeds/<id>/seed.json plus its screenshots, given to every builder in a seeded round.
function loadSeed(id) {
  if (!id) return null;
  const dir = path.join(G.dir, 'seeds', id), meta = readJson(path.join(dir, 'seed.json'), null);
  if (!meta) { console.error(`No seed "${id}" (expected ${path.relative(ROOT, dir)}/seed.json).`); process.exit(1); }
  const rel = (meta.images || []).map((f) => path.relative(ROOT, path.join(dir, f)).split(path.sep).join('/'));
  return { id, ...meta, images: rel, abs: rel.map((f) => path.join(ROOT, f)) };
}

// Judge each build of a seeded round against the full guide it was seeded from (kept outside the repo during the
// round, so no builder could read it).
async function compare(n) {
  const { dir, builds, meta } = readRound(n);
  const guideFile = opt('guide', '');
  if (!guideFile || !fs.existsSync(guideFile)) { console.error('Give the full guide with --guide <file>.'); process.exit(1); }
  const guide = fs.readFileSync(guideFile, 'utf8');
  fs.writeFileSync(path.join(dir, 'guide.md'), guide, 'utf8');
  log(`round ${n}: the judge compares ${builds.length} build(s) with the full guide`);
  const r = await ask('judge', comparePrompt({ root: ROOT, guide, builds, seed: meta.seed ? loadSeed(meta.seed) : null }), ['Read', 'Grep', 'Bash(node tools/poe2db.mjs:*)'], path.join(dir, 'compare.raw.txt'));
  if (r) writeJson(path.join(dir, 'compare.json'), r.value);
}

// ---------- stages ----------
async function forge(n) {
  const dir = roundDir(n); fs.mkdirSync(dir, { recursive: true });
  const only = list('only').length ? list('only') : team('builders');
  const builders = personas().filter((p) => !only.length || only.includes(p.id));
  const revise = flag('revise');
  const L = lessons();
  let theme = opt('theme', '');
  if (theme === 'next') theme = L.themeIdea || '';
  const seed = loadSeed(opt('seed', ''));
  if (seed && !theme) theme = `completing ${seed.name}`;
  writeJson(path.join(dir, 'round.json'), { round: n, startedAt: new Date().toISOString(), agent, revise, theme, seed: seed?.id || null, builders: builders.map((p) => p.id), lessonsSeen: (L.lessons || []).map((l) => l.id) });
  const avoid = [...playerBuilds(), ...earlierGuildBuilds(n)];
  log(`round ${n}: forging ${builders.length} build(s)${revise ? ' (revising)' : ''}${theme ? `, theme "${theme}"` : ''}`);
  await pool(builders, Number(opt('parallel', 4)), async (p) => {
    let previous = null, feedback = [];
    if (revise) {
      const prev = roundNums().filter((k) => k < n).reverse().map(readRound).find((r) => r.builds.some((b) => b.persona === p.id));
      const pb = prev?.builds.find((b) => b.persona === p.id);
      if (pb) {
        previous = pb.build;
        feedback = prev.critiques.flatMap((c) => c.reviews.filter((r) => r.build === pb.id).map((r) => ({ ...r, reviewer: c.personaName, kind: c.kind })));
      }
    }
    const r = await ask(`build ${p.id}`, forgePrompt({ root: ROOT, persona: p, lessons: L, avoid, previous, feedback, theme, seed }), BUILD_TOOLS, path.join(dir, `build-${p.id}.raw.txt`), seed && !previous && agent === 'codex' ? seed.abs : []);
    if (r) writeJson(path.join(dir, `build-${p.id}.json`), { id: `${pad(n)}-${p.id}`, round: n, persona: p.id, personaName: p.name, kind: p.kind, revisedFrom: previous ? previous.title : null, build: r.value, run: { secs: r.secs, lookups: r.lookups, cost: r.cost, agent } });
  });
}


// A relay round: each builder starts one build, then every build passes along the team, one leg per builder
// (Spark, Scaffold, Armour, Finish). Each leg is saved in rounds/NNN/relay/, so a stopped round resumes
// where it left off; the finished build is build-<starter>.json, judged like any other.
async function relay(n) {
  const dir = roundDir(n), rdir = path.join(dir, 'relay'); fs.mkdirSync(rdir, { recursive: true });
  const only = list('only').length ? list('only') : team('builders');
  const builders = personas().filter((p) => !only.length || only.includes(p.id));
  if (builders.length < 2) { console.error('A relay needs at least two builders.'); process.exit(1); }
  const legs = Math.min(Number(opt('legs', Math.min(builders.length, RELAY_LEGS.length))), RELAY_LEGS.length);
  const L = lessons();
  let theme = opt('theme', '');
  if (theme === 'next') theme = L.themeIdea || '';
  const order = (i) => Array.from({ length: legs }, (_, j) => builders[(i + j) % builders.length]);
  const old = readJson(path.join(dir, 'round.json'), null);
  writeJson(path.join(dir, 'round.json'), { round: n, startedAt: old?.startedAt || new Date().toISOString(), agent, mode: 'relay', legs, theme, builders: builders.map((p) => p.id), chains: builders.map((p, i) => order(i).map((q) => q.id)), lessonsSeen: (L.lessons || []).map((l) => l.id) });
  const avoid = [...playerBuilds(), ...earlierGuildBuilds(n)];
  log(`round ${n}: relay, ${builders.length} build(s) x ${legs} leg(s)${theme ? ', with a brief' : ''}`);
  await pool(builders.map((p, i) => ({ starter: p, legsBy: order(i) })), Number(opt('parallel', 4)), async ({ starter, legsBy }) => {
    const chain = [];
    for (let k = 1; k <= legs; k++) {
      const p = legsBy[k - 1], file = path.join(rdir, `${starter.id}-leg${k}.json`);
      let leg = readJson(file, null);
      if (!leg) {
        let r = null;
        for (let t = 0; t < 2 && !r?.value?.build; t++) r = await ask(`${starter.id} leg ${k} (${RELAY_LEGS[k - 1].name}) by ${p.id}`, relayPrompt({ root: ROOT, persona: p, lessons: L, avoid, theme, leg: k, legs, chain }), BUILD_TOOLS, path.join(rdir, `${starter.id}-leg${k}.raw.txt`));
        if (!r?.value?.build) { log(`  ${starter.id}: the relay stopped at leg ${k}`); return; }
        leg = { leg: k, stage: RELAY_LEGS[k - 1].name, persona: p.id, personaName: p.name, build: r.value.build, handoff: r.value.handoff || {}, run: { secs: r.secs, lookups: r.lookups, cost: r.cost, agent } };
        writeJson(file, leg);
      }
      chain.push(leg);
    }
    const sum = (key) => chain.reduce((a, c) => a + (c.run?.[key] || 0), 0);
    writeJson(path.join(dir, `build-${starter.id}.json`), { id: `${pad(n)}-${starter.id}`, round: n, persona: starter.id, personaName: chain.map((c) => c.personaName).join(' → '), kind: 'streamer', relay: chain.map(({ leg, stage, persona, personaName, handoff, run }) => ({ leg, stage, persona, personaName, handoff, cost: run?.cost || 0 })), build: chain[chain.length - 1].build, run: { secs: sum('secs'), lookups: sum('lookups'), cost: sum('cost'), agent } });
    log(`  ${starter.id}: relay finished, "${chain[chain.length - 1].build.title}"`);
  });
}

async function critique(n) {
  const { dir, builds } = readRound(n);
  if (!builds.length) { console.error(`Round ${n} has no builds to critique.`); process.exit(1); }
  const only = list('critics').length ? list('critics') : team('critics');
  const critics = personas().filter((p) => !only.length || only.includes(p.id));
  const L = lessons();
  log(`round ${n}: ${critics.length} critic(s) reviewing ${builds.length} build(s)`);
  await pool(critics, Number(opt('parallel', 4)), async (p) => {
    const theirs = builds.filter((b) => b.persona !== p.id).map((b) => ({ id: b.id, build: b.build }));
    if (!theirs.length) return;
    const r = await ask(`critic ${p.id}`, critiquePrompt({ root: ROOT, persona: p, builds: theirs, lessons: L }), CRITIC_TOOLS, path.join(dir, `critique-${p.id}.raw.txt`));
    if (r) writeJson(path.join(dir, `critique-${p.id}.json`), { round: n, persona: p.id, personaName: p.name, kind: p.kind, reviews: (r.value.reviews || []).filter((x) => theirs.some((b) => b.id === x.build)), run: { secs: r.secs, lookups: r.lookups, cost: r.cost, agent } });
  });
}

async function learn(n) {
  const { dir, builds, critiques } = readRound(n);
  if (!critiques.length) { console.error(`Round ${n} has no critiques to learn from.`); process.exit(1); }
  const st = standings(builds, critiques);
  log(`round ${n}: the chronicler is learning from ${critiques.length} critique(s)`);
  const store = lessons();
  const r = await ask('chronicler', learnPrompt({ root: ROOT, round: n, builds, critiques, lessons: store, standings: st, playerBuilds: playerBuilds() }), LEARN_TOOLS, path.join(dir, 'learn.raw.txt'));
  if (!r) return;
  writeJson(path.join(dir, 'learn.json'), r.value);
  const merged = mergeLessons(store, r.value, n, readJson(G.personas, { personas: [] }).personas || []);
  writeJson(G.lessons, merged);
  fs.writeFileSync(G.lessonsMd, renderLessons(merged), 'utf8');
  const ledger = readJson(G.ledger, { rounds: [] });
  ledger.rounds = ledger.rounds.filter((x) => x.round !== n).concat({ round: n, at: new Date().toISOString(), standings: st.map(({ id, title, persona, kind, mean, streamer, noob, axes }) => ({ id, title, persona, kind, mean, streamer, noob, axes })), lessons: merged.lessons.length });
  writeJson(G.ledger, ledger);
  log(`lessons: ${merged.lessons.length} active (${(r.value.lessons || []).length} new or reinforced, ${(r.value.retire || []).length} retired)`);
  const forLoom = merged.lessons.filter((l) => !l.scope || l.scope === 'all' || l.scope === 'streamer').length;
  log(`wired into Loom: ${forLoom} lesson(s) and ${merged.takeaways?.length || 0} takeaway(s) for the player's builds now go into Analyse and Counsel (lib/prompts.mjs guildLessons); press Analyse to re-check the player's build against them`);
}

// ---------- reports ----------
function report(n) {
  const { builds, critiques, learned, meta } = readRound(n);
  const st = standings(builds, critiques);
  const prev = readJson(G.ledger, { rounds: [] }).rounds.filter((x) => x.round < n).pop();
  const prevMean = prev ? Math.round((prev.standings.reduce((a, s) => a + (s.mean || 0), 0) / prev.standings.length) * 10) / 10 : null;
  const roundMean = st.length ? Math.round((st.reduce((a, s) => a + (s.mean || 0), 0) / st.length) * 10) / 10 : null;
  const L = [];
  L.push(`# Guild round ${n}${meta.revise ? ' (revisions)' : ''}${meta.theme ? `: ${meta.theme}` : ''}`, '');
  L.push(`Agent: ${meta.agent || '?'}. Builds: ${builds.length}. Critics: ${critiques.length}. Mean score ${roundMean ?? '-'}/10${prevMean != null ? ` (last round ${prevMean})` : ''}.`, '');
  L.push('## Standings', '');
  for (const s of st) L.push(`- **${s.title}** by ${s.persona}: ${s.mean ?? '-'}/10 (experienced ${s.streamer ?? '-'}, newcomers ${s.noob ?? '-'}; ${SCORE_AXES.map((a) => `${a} ${s.axes[a] ?? '-'}`).join(', ')})`);
  L.push('');
  if (learned) {
    L.push('## What the chronicler learned', '', learned.summary || '', '');
    for (const l of learned.lessons || []) L.push(`- ${l.id ? `(reinforces ${l.id}) ` : ''}${l.text}`);
    if (learned.playerTakeaways?.length) { L.push('', '### Worth trying in your own build'); for (const t of learned.playerTakeaways) L.push(`- ${t}`); }
    if (learned.newcomerConfusions?.length) { L.push('', '### What confused the newcomers'); for (const t of learned.newcomerConfusions) L.push(`- ${t}`); }
    L.push('');
  }
  const cmp = readJson(path.join(roundDir(n), 'compare.json'), null);
  if (cmp) {
    L.push('## Against the full guide', '', cmp.summary || '', '');
    for (const x of [...(cmp.results || [])].sort((a, b) => (b.alignment || 0) - (a.alignment || 0))) {
      const b = builds.find((y) => y.id === x.build);
      L.push(`### ${b?.build?.title || x.build} (${b?.personaName || ''}): alignment ${x.alignment}/10, potential ${x.potential}`, '', x.why || '');
      if (x.matched?.length) L.push(`- **Matched:** ${x.matched.join('; ')}`);
      for (const d of x.diverged || []) L.push(`- **Diverged (${d.verdict}):** ${d.what}. Guide: ${d.guide}. Build: ${d.build}.${d.note ? ` ${d.note}` : ''}`);
      if (x.missed?.length) L.push(`- **Missed:** ${x.missed.join('; ')}`);
      if (x.beyond?.length) L.push(`- **Beyond the guide:** ${x.beyond.join('; ')}`);
      L.push('');
    }
    if (cmp.best) L.push(`**Most potential:** ${cmp.best}`, '');
    if (cmp.guideGaps?.length) { L.push('**Where 1.0 may change the guide:**'); for (const t of cmp.guideGaps) L.push(`- ${t}`); L.push(''); }
  }
  L.push('## The builds', '');
  for (const b of builds) {
    const x = b.build;
    L.push(`### ${x.title} (${b.personaName}, ${b.id})`, '', x.pitch || '', '');
    L.push(`- **Class:** ${x.class || '?'}, ${x.ascendancy || '?'}. Budget ${x.budget || '?'}, difficulty ${x.difficulty ?? '?'}/5.`);
    L.push(`- **Engine:** ${x.engine || ''}`);
    L.push(`- **Skills:** ${(x.skills || []).map((s) => `${s.name}${s.supports?.length ? ` [${s.supports.join(', ')}]` : ''}`).join('; ')}`);
    L.push(`- **Gear:** ${(x.gear || []).map((g) => `${g.slot}: ${g.name}`).join('; ')}`);
    L.push(`- **Defences:** ${(x.defences || []).join('; ')}`);
    if (x.inCharacter) L.push(`- **In character:** _${x.inCharacter}_`);
    L.push('', '**Feedback**', '');
    for (const c of critiques) {
      const r = c.reviews.find((y) => y.build === b.id); if (!r) continue;
      L.push(`- **${c.personaName}** (${r.overall}/10): ${r.comment || ''}`);
      for (const [k, arr] of [['+', r.plaudits], ['-', r.criticisms], ['>', r.suggestions]]) for (const t of arr || []) L.push(`  - ${k} ${t}`);
      for (const f of (r.factcheck || []).filter((y) => y.verdict !== 'ok')) L.push(`  - fact-check ${f.verdict}: ${f.claim}: ${f.note}`);
    }
    L.push('');
  }
  const text = L.join('\n');
  fs.writeFileSync(path.join(roundDir(n), 'report.md'), text, 'utf8');
  return text;
}

// ---------- promote a build to a Loom variant (lib/guild.mjs promoteBuild; Loom's Guild page does the same) ----------
function promote(spec) {
  const [rn, pid] = String(spec || '').split('/');
  try { const id = promoteBuild({ dataDir: DATA, round: Number(rn), persona: pid }); console.log(`Made variant ${id}. Pick it in Loom's variant picker and press Analyse to chart it.`); }
  catch (e) { console.error(e.message); process.exit(1); }
}

// ---------- main ----------
const nArg = () => Number(opt('round', positional[0] || latest()));
switch (cmd) {
  case 'personas':
    for (const p of personas()) console.log(`${p.id.padEnd(13)} ${p.kind.padEnd(9)} ${p.name}  (${p.inspiredBy})`);
    break;
  case 'round': {
    pickAgent();
    const n = latest() + 1;
    await (flag('relay') ? relay(n) : forge(n)); await critique(n); await learn(n);
    console.log(`\n${report(n)}`);
    break;
  }
  case 'forge': case 'relay': case 'critique': case 'learn': case 'compare': {
    pickAgent();
    const n = cmd === 'forge' || cmd === 'relay' ? Number(opt('round', latest() + 1)) : nArg();
    await ({ forge, relay, critique, learn, compare })[cmd](n);
    if (cmd !== 'forge' && cmd !== 'relay') console.log(`\n${report(n)}`);
    break;
  }
  case 'report': { const n = nArg(); if (!n) { console.log('No rounds yet.'); break; } console.log(report(n)); break; }
  case 'lessons': console.log(fs.existsSync(G.lessonsMd) ? fs.readFileSync(G.lessonsMd, 'utf8') : 'No lessons yet.'); break;
  case 'promote': promote(positional[0]); break;
  default: console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 20).map((l) => l.replace(/^\/\/ ?/, '')).join('\n'));
}
