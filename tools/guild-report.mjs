#!/usr/bin/env node
// Guild report: a step-through of every build across two Guild rounds, drawn by Loom's own Flow view.
//
//   node tools/guild-report.mjs [--from 1 --to 2] [--only a,b] [--no-chart] [--no-shots]
//
// 1. Chart. One agent run per build reads both rounds' versions and their critiques and returns a Flow graph
//    for each round (same ids for the same things) and the bugs: the critics' main findings, each tied to the
//    nodes it is about, and whether the revision fixed it. Cached in rounds/<to>/chart-<persona>.json.
// 2. Shots. A sandbox Loom (port 4790, a copy of data/) draws each graph with its bugs as red crayon notes;
//    headless Chrome takes the whole chart, a close-up of each bug with its note opened, and for each fixed
//    bug the same cards after the revision.
// 3. Site. rounds/<to>/site/: index.html (from tools/guild-report.html) with data.json and shots/*.webp.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runAgent, resolveAgent } from '../lib/agents.mjs';
import { guildPaths, readJson, writeJson, extractJson, standings } from '../lib/guild.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const G = guildPaths(ROOT);
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const FROM = Number(opt('from', 1)), TO = Number(opt('to', 2));
const ONLY = opt('only', '').split(',').filter(Boolean);
const pad3 = (n) => String(n).padStart(3, '0');
const R = (n) => path.join(G.rounds, pad3(n));
const SITE = path.join(R(TO), 'site'), SHOTS = path.join(SITE, 'shots');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(`[${new Date().toLocaleTimeString('en-GB')}]`, ...a);

function readRound(n) {
  const dir = R(n), files = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
  return {
    builds: files.filter((f) => /^build-.+\.json$/.test(f)).map((f) => readJson(path.join(dir, f), null)).filter((b) => b?.build),
    critiques: files.filter((f) => /^critique-.+\.json$/.test(f)).map((f) => readJson(path.join(dir, f), null)).filter((c) => c?.reviews),
    learned: readJson(path.join(dir, 'learn.json'), null),
  };
}
const A = readRound(FROM), B = readRound(TO);
const personas = (readJson(G.personas, { personas: [] }).personas || []).filter((p) => !ONLY.length || ONLY.includes(p.id));
const reviewsOf = (round, id) => round.critiques.flatMap((c) => c.reviews.filter((r) => r.build === id).map((r) => ({ critic: c.personaName, kind: c.kind, overall: r.overall, criticisms: r.criticisms, suggestions: r.suggestions, factcheck: (r.factcheck || []).filter((f) => f.verdict === 'wrong') })));

// ---------- 1. chart ----------
const CHART_SCHEMA = `{
  "before": { "nodes": [NODE], "edges": [EDGE], "groups": [GROUP] },
  "after":  { "nodes": [NODE], "edges": [EDGE], "groups": [GROUP] },
  "bugs": [{
    "title": "at most five words, plain",
    "detail": "two sentences: what is wrong and why it matters, naming the critics who raised it",
    "severity": "high|medium|low",
    "factcheck": true,
    "critics": ["critic names"],
    "before": ["ids of the 'before' nodes it is about, one to three"],
    "status": "fixed|partly|still",
    "fix": "one sentence: what the revision changed, or why it did not",
    "after": ["ids of the 'after' nodes that show the fix or still carry the bug, one to three"]
  }],
  "newBugs": [{ "title": "", "detail": "", "severity": "high|medium|low", "factcheck": false, "critics": [], "after": ["after node ids"] }]
}
NODE = { "id": "kebab-case", "label": "exact in-game name or a short name", "type": "skill|support|gear|passive|ascendancy|mechanic|resource|defence|payoff", "era": "one", "confidence": "solid|likely|speculative", "summary": "under 90 characters", "detail": ["tooltip lines"], "supports": ["support names in socket order, skill nodes only"] }
EDGE = { "from": "id", "to": "id", "kind": "enables|scales|triggers|converts|sustains|requires|conflicts", "label": "at most four words" }
GROUP = { "id": "kebab", "label": "two to four words", "note": "one line", "nodes": ["ids"] }`;

function chartPrompt(p, a, b) {
  return `You are charting two versions of one Path of Exile 2 build for a report, using Loom's Flow chart format (see lib/prompts.mjs for the full schema if you need it). Read nothing else; everything is below.

The build was made by "${p.name}". Round ${FROM} is the first version; round ${TO} is the revision after the other personas critiqued it.

# Round ${FROM} version ("before")
${JSON.stringify(a.build)}

# What the critics said about it
${JSON.stringify(reviewsOf(A, a.id))}

# Round ${TO} version ("after")
${JSON.stringify(b.build)}

# What the critics said about the revision
${JSON.stringify(reviewsOf(B, b.id))}

# Task
1. Draw each version as a Flow graph: 8 to 18 nodes, edges pointing the way power flows, ending in one or two "payoff" nodes (clear, boss damage, survival). Put each skill's supports in its "supports" list rather than as nodes, unless a support is the point of a bug. Use the same id for the same thing in both versions. 2 to 4 groups of 2 to 6 nodes, each node in at most one group.
2. "bugs": the four to six most important problems the critics found in the round ${FROM} version. Merge criticisms that say the same thing; prefer ones several critics raised, and every fact-check marked wrong. Tie each to the nodes it is about (make sure those nodes exist), then judge from the round ${TO} version whether it was fixed, partly fixed, or is still there.
3. "newBugs": up to three important problems the critics raised only about the revision.
Titles are short and plain: they are written on the chart in crayon.

Reply with ONE JSON object, nothing before or after:
${CHART_SCHEMA}`;
}

async function chart() {
  const agent = resolveAgent(opt('agent', readJson(path.join(ROOT, 'data', 'settings.json'), {}).agent || 'auto'));
  if (agent === 'paste') throw new Error('Charting needs Claude Code or Codex.');
  const jobs = personas.map((p) => ({ p, a: A.builds.find((x) => x.persona === p.id), b: B.builds.find((x) => x.persona === p.id), file: path.join(R(TO), `chart-${p.id}.json`) }))
    .filter((j) => j.a && j.b && (args.includes('--rechart') || !fs.existsSync(j.file)));
  log(`charting ${jobs.length} build(s) with ${agent}`);
  let i = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (i < jobs.length) {
      const j = jobs[i++], t0 = Date.now();
      let r, v; // a chart run now and then returns JSON that does not parse: try once more before giving up
      for (let t = 0; t < 2 && !v?.before?.nodes; t++) { r = await runAgent(agent, { cwd: ROOT, prompt: chartPrompt(j.p, j.a, j.b), tools: ['Read'], onEvent: () => {} }); v = extractJson(r.text); }
      if (!v?.before?.nodes) { fs.writeFileSync(j.file.replace(/\.json$/, '.raw.txt'), r.text || r.stderr || '', 'utf8'); log(`  ${j.p.id}: no chart`); continue; }
      writeJson(j.file, v);
      log(`  ${j.p.id}: ${v.bugs?.length || 0} bugs, ${v.newBugs?.length || 0} new, ${Math.round((Date.now() - t0) / 1000)}s${r.cost ? `, $${r.cost.toFixed(2)}` : ''}`);
    }
  }));
}

// ---------- 2. shots ----------
const PORT = 4790, CDP = 9356;
const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome'].find((p) => fs.existsSync(p));

function analysisFor(p, c, side, build) {
  const g = c[side];
  const ids = new Set(g.nodes.map((n) => n.id));
  const keep = (list) => (list || []).filter((x) => ids.has(x));
  const gaps = side === 'before'
    ? c.bugs.map((x) => ({ title: x.title, detail: x.detail, severity: x.severity, status: 'open', nodes: keep(x.before) }))
    : [...c.bugs.filter((x) => x.status !== 'fixed').map((x) => ({ title: x.title, detail: `${x.status === 'partly' ? 'Partly fixed' : 'Still there'}: ${x.fix}`, severity: x.severity, status: 'open', nodes: keep(x.after) })),
      ...(c.newBugs || []).map((x) => ({ title: x.title, detail: x.detail, severity: x.severity, status: 'open', nodes: keep(x.after) }))];
  return { title: `${build.title} [${side} ${Date.now()}]`, verdict: build.pitch || '', nodes: g.nodes, edges: (g.edges || []).filter((e) => ids.has(e.from) && ids.has(e.to)), groups: (g.groups || []).map((x) => ({ ...x, nodes: keep(x.nodes) })).filter((x) => x.nodes.length >= 2), gaps, keywords: [], avoid: [], untapped: [], changes: [], gotchas: [], next: [], questions: [] };
}

async function shots(charts) {
  if (!CHROME) throw new Error('Chrome not found.');
  const OUT = path.join(os.tmpdir(), 'loom-guild-report'), DATA = path.join(OUT, 'data');
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(SHOTS, { recursive: true });
  fs.cpSync(path.join(ROOT, 'data'), DATA, { recursive: true, filter: (s) => !s.includes(`${path.sep}guild${path.sep}`) && !s.includes(`${path.sep}variants${path.sep}`) });
  fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ agent: 'paste', connected: 'paste', variant: 'main' }));
  const up = async () => { try { return (await fetch(`http://localhost:${PORT}/api/board`)).ok; } catch { return false; } };
  if (await up()) throw new Error(`Something is already listening on :${PORT}.`);
  const server = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), LOOM_DATA: DATA }, stdio: 'ignore' });
  const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', `--remote-debugging-port=${CDP}`, `--user-data-dir=${path.join(OUT, 'chrome')}`, 'about:blank'], { stdio: 'ignore' });
  let ws, seq = 0; const pending = new Map();
  const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => { const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
  const shoot = async (name, rect, scale) => {
    const r = await send('Page.captureScreenshot', { format: 'png', clip: { ...rect, scale }, captureBeyondViewport: true });
    const png = path.join(OUT, `${name}.png`), webp = path.join(SHOTS, `${name}.webp`);
    fs.writeFileSync(png, Buffer.from(r.data, 'base64'));
    const m = spawnSync('magick', [png, '-quality', '84', webp]);
    if (m.status !== 0) fs.copyFileSync(png, webp.replace(/\.webp$/, '.png'));
    return `shots/${path.basename(m.status === 0 ? webp : webp.replace(/\.webp$/, '.png'))}`;
  };
  const rectOf = (sel) => `(() => { const rs = [...document.querySelectorAll(${JSON.stringify(sel)})].map((e) => e.getBoundingClientRect()).filter((q) => q.width && q.height); if (!rs.length) return null; const x0 = Math.min(...rs.map((q) => q.left)), y0 = Math.min(...rs.map((q) => q.top)); return { x: x0 + scrollX, y: y0 + scrollY, width: Math.max(...rs.map((q) => q.right)) - x0, height: Math.max(...rs.map((q) => q.bottom)) - y0 }; })()`;
  const grow = (r, p, minW = 0, minH = 0) => { const w = Math.max(r.width + 2 * p, minW), h = Math.max(r.height + 2 * p, minH); return { x: Math.max(0, r.x + r.width / 2 - w / 2), y: Math.max(0, r.y + r.height / 2 - h / 2), width: w, height: h }; };
  const out = {};
  try {
    for (let i = 0; i < 40 && !(await up()); i++) await wait(250);
    let target;
    for (let i = 0; i < 40 && !target; i++) { await wait(250); try { target = (await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json()).find((t) => t.type === 'page'); } catch {} }
    ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((r) => ws.addEventListener('open', r));
    ws.addEventListener('message', (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { const p = pending.get(d.id); pending.delete(d.id); d.error ? p.rej(new Error(d.error.message)) : p.res(d.result); } });
    await send('Page.enable'); await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 2400, height: 1500, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: `http://localhost:${PORT}/#flow` });
    await wait(2500);
    await ev(`localStorage.setItem('loom.flow.dir', 'lr'); document.querySelector('.tab[data-view=flow]')?.click()`);
    await wait(1200);
    for (const [pid, { c, a, b }] of Object.entries(charts)) {
      out[pid] = { before: null, after: null, bugs: [], newBugs: [] };
      for (const side of ['before', 'after']) {
        const an = analysisFor(pid, c, side, side === 'before' ? a.build : b.build);
        fs.writeFileSync(path.join(DATA, 'board.json'), JSON.stringify({ name: an.title, cards: [], gear: [], layout: 'scrapbook', trees: {} }));
        fs.writeFileSync(path.join(DATA, 'analysis.json'), JSON.stringify(an));
        let ok = false;
        for (let i = 0; i < 100 && !ok; i++) { await wait(200); ok = await ev(`document.querySelector('#flow-title')?.textContent === ${JSON.stringify(an.title)}`); }
        if (!ok) { await send('Page.reload'); await wait(2500); await ev(`document.querySelector('.tab[data-view=flow]')?.click()`); for (let i = 0; i < 60 && !ok; i++) { await wait(200); ok = await ev(`document.querySelector('#flow-title')?.textContent === ${JSON.stringify(an.title)}`); } }
        if (!ok) { log(`  ${pid} ${side}: the page did not pick up the chart`); continue; }
        await wait(1200);
        const whole = await ev(rectOf('.fnode, .fnote, g.ring .ring-line, .edge-line'));
        const big = grow(whole, 24);
        out[pid][side] = await shoot(`${pid}-${side}`, big, Math.min(1.25, 2400 / Math.max(big.width, big.height)));
        // a close-up of each note: the note, its arrows' cards, and its card opened beside them
        const notes = await ev(`[...document.querySelectorAll('.fnote')].map((e) => ({ id: e.dataset.note, targets: (e.dataset.targets || '').split(' ').filter(Boolean) }))`);
        for (const n of notes) {
          const k = Number(String(n.id).split(':')[1]);
          await ev(`(() => { const e = document.querySelector('.fnote[data-note="${n.id}"]'); e?.dispatchEvent(new MouseEvent('mouseenter')); e?.onmouseenter?.(); })()`);
          await wait(450);
          const sel = [`.fnote[data-note="${n.id}"]`, ...n.targets.map((t) => `.fnode[data-id="${t}"]`), '.fnote-tip'].join(', ');
          const r = await ev(rectOf(sel));
          const file = r ? await shoot(`${pid}-${side}-bug${k}`, grow(r, 26, 520, 300), 1.6) : null;
          await ev(`(() => { const e = document.querySelector('.fnote[data-note="${n.id}"]'); e?.dispatchEvent(new MouseEvent('mouseleave')); e?.onmouseleave?.(); })()`);
          await wait(200);
          (out[pid][side === 'before' ? 'bugs' : 'afterNotes'] ||= [])[k] = file;
        }
        // after the revision: the cards each fixed bug was about, with no note on them
        if (side === 'after') {
          for (const [k, bug] of c.bugs.entries()) {
            if (bug.status !== 'fixed') continue;
            const ids = (bug.after || []).filter((id) => c.after.nodes.some((x) => x.id === id));
            if (!ids.length) continue;
            const r = await ev(rectOf(ids.map((t) => `.fnode[data-id="${t}"]`).join(', ')));
            if (r) (out[pid].fixed ||= [])[k] = await shoot(`${pid}-after-fix${k}`, grow(r, 40, 520, 300), 1.6);
          }
        }
        log(`  ${pid} ${side}: chart and ${notes.length} close-up(s)`);
      }
    }
  } finally { try { ws?.close(); } catch {} chrome.kill(); server.kill(); }
  return out;
}

// ---------- 3. site ----------
function site(charts, pics) {
  const sA = standings(A.builds, A.critiques), sB = standings(B.builds, B.critiques);
  const builds = Object.entries(charts).map(([pid, { c, a, b, p }]) => {
    const before = sA.find((s) => s.id === a.id) || {}, after = sB.find((s) => s.id === b.id) || {};
    const afterNotes = pics[pid]?.afterNotes || [];
    // the after-chart's notes are the unfixed bugs first, then the new ones, in that order
    const unfixed = c.bugs.map((x, k) => ({ x, k })).filter(({ x }) => x.status !== 'fixed');
    return {
      id: pid, persona: p.name, kind: p.kind, inspiredBy: p.inspiredBy,
      before: { title: a.build.title, pitch: a.build.pitch, cls: `${a.build.class || ''}, ${a.build.ascendancy || ''}`.split('.')[0], score: before.mean, axes: before.axes, shot: pics[pid]?.before, inCharacter: a.build.inCharacter },
      after: { title: b.build.title, pitch: b.build.pitch, cls: `${b.build.class || ''}, ${b.build.ascendancy || ''}`.split('.')[0], score: after.mean, axes: after.axes, shot: pics[pid]?.after, inCharacter: b.build.inCharacter,
        skills: (b.build.skills || []).map((s) => ({ name: s.name, supports: s.supports || [] })), defences: b.build.defences || [], playstyle: b.build.playstyle || '' },
      bugs: c.bugs.map((x, k) => ({ ...x, shot: pics[pid]?.bugs?.[k] || null, fixShot: pics[pid]?.fixed?.[k] || afterNotes[unfixed.findIndex((u) => u.k === k)] || null })),
      newBugs: (c.newBugs || []).map((x, k) => ({ ...x, shot: afterNotes[unfixed.length + k] || null })),
    };
  }).sort((x, y) => (y.after.score ?? 0) - (x.after.score ?? 0));
  const lessons = readJson(G.lessons, { lessons: [] });
  const data = { generated: new Date().toLocaleString('en-GB'), from: FROM, to: TO, learnedA: A.learned, learnedB: B.learned, lessons: lessons.lessons, retired: lessons.retired || [], confusions: lessons.newcomerConfusions || [], builds };
  fs.mkdirSync(SITE, { recursive: true });
  const tpl = fs.readFileSync(path.join(ROOT, 'tools', 'guild-report.html'), 'utf8');
  fs.writeFileSync(path.join(SITE, 'index.html'), tpl.replace('/*DATA*/null', JSON.stringify(data).replace(/</g, '\\u003c')), 'utf8');
  log(`site: ${path.relative(ROOT, path.join(SITE, 'index.html'))}`);
}

// ---------- main ----------
if (!args.includes('--no-chart')) await chart();
const charts = {};
for (const p of personas) {
  const c = readJson(path.join(R(TO), `chart-${p.id}.json`), null);
  const a = A.builds.find((x) => x.persona === p.id), b = B.builds.find((x) => x.persona === p.id);
  if (c && a && b) charts[p.id] = { c, a, b, p };
}
const picsFile = path.join(SITE, 'shots.json');
const pics = args.includes('--no-shots') ? readJson(picsFile, {}) : await shots(charts);
writeJson(picsFile, pics);
site(charts, pics);
