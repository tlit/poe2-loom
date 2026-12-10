#!/usr/bin/env node
// Line lab: measures how Flow draws its lines, boxes, groups, ports, arrowheads and labels, on synthetic stress
// scenarios (scenarios.mjs) and on the real builds (main and every variant), in both layouts.
//
//   node tools/linelab/run.mjs                 everything
//   node tools/linelab/run.mjs --only fan-in,build:main
//   node tools/linelab/run.mjs --no-shots      numbers only (faster)
//   node tools/linelab/run.mjs --dump a>b      also print that link's plan (its lanes) and the lanes near it
//   node tools/linelab/run.mjs --out <dir>     where the report goes (default: the OS temp folder, loom-linelab)
//
// It runs its own sandbox Loom on port 4790 over a copy of data/ in the output folder, drives headless Chrome,
// and writes report.html (every scenario, both layouts, the full chart and a close-up of each issue) and
// report.json. It never touches port 4712 or the repo's data/. Exit code 1 if any hard rule is broken.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SCENARIOS } from './scenarios.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '..', '..');
const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const OUT = path.resolve(opt('--out') || path.join(os.tmpdir(), 'loom-linelab'));
const ONLY = opt('--only')?.split(',').map((s) => s.trim()).filter(Boolean);
const SHOTS = !args.includes('--no-shots');
const DUMP = opt('--dump');
const PORT = 4790, CDP = 9355;
const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome'].find((p) => fs.existsSync(p));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// hard rules fail the run; the rest are scored
const HARD = ['behind', 'shared', 'leavesGroup', 'headBent', 'labelClash', 'sharp', 'jog'];
const SHOW = ['sharp', 'slanted', 'jog', 'shared', 'crowded', 'behind', 'trespass', 'ringHug', 'leavesGroup', 'headBent', 'portCrowd', 'crayonCrowd', 'labelClash', 'crossings'];
const ORDER = ['behind a card', 'lines on top of each other', 'leaves its own group', 'sharp corner', 'head off its line', 'through a group', 'needless jog', 'almost straight', 'lines crowding', 'ports crowded', 'crayon head crowded', 'hugging a group', 'label over a card', 'labels overlap'];

// ---------- the sandbox data ----------
const DATA = path.join(OUT, 'data');
fs.mkdirSync(OUT, { recursive: true });
fs.rmSync(DATA, { recursive: true, force: true });
fs.cpSync(path.join(repo, 'data'), DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ agent: 'paste', connected: 'paste', variant: 'main' }));
const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const builds = [{ name: 'build:main', dir: path.join(repo, 'data') }];
const vdir = path.join(repo, 'data', 'variants');
if (fs.existsSync(vdir)) for (const v of fs.readdirSync(vdir)) if (fs.existsSync(path.join(vdir, v, 'analysis.json'))) builds.push({ name: `build:${v}`, dir: path.join(vdir, v) });
const emptyBoard = { name: 'Line lab', cards: [], gear: [], layout: 'scrapbook', trees: {} };
const cases = [
  ...SCENARIOS.map((s) => ({ name: s.name, why: s.why, analysis: s.analysis, board: emptyBoard })),
  ...builds.map((b) => ({ name: b.name, why: 'The real build as the player sees it.', analysis: read(path.join(b.dir, 'analysis.json')), board: fs.existsSync(path.join(b.dir, 'board.json')) ? read(path.join(b.dir, 'board.json')) : emptyBoard })),
].filter((c) => !ONLY || ONLY.includes(c.name));

// ---------- the sandbox server and the browser ----------
const up = async () => { try { return (await fetch(`http://localhost:${PORT}/api/board`)).ok; } catch { return false; } };
if (await up()) { console.error(`Something is already listening on :${PORT}. Stop it first (the lab runs its own sandbox there).`); process.exit(2); }
if (!CHROME) { console.error('Chrome not found.'); process.exit(2); }
const server = spawn(process.execPath, ['server.mjs'], { cwd: repo, env: { ...process.env, PORT: String(PORT), LOOM_DATA: DATA }, stdio: 'ignore' });
const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', `--remote-debugging-port=${CDP}`, `--user-data-dir=${path.join(OUT, 'chrome')}`, 'about:blank'], { stdio: 'ignore' });
let ws, seq = 0;
const pending = new Map(), errors = [];
const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); });
const ev = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
};
const shot = async (file, clip) => {
  const r = await send('Page.captureScreenshot', { format: 'png', clip, captureBeyondViewport: true });
  fs.writeFileSync(path.join(OUT, file), Buffer.from(r.data, 'base64'));
  return file;
};

const results = [];
let failed = 0;
try {
  for (let i = 0; i < 40 && !(await up()); i++) await wait(250);
  if (!(await up())) throw new Error('the sandbox server did not start');
  let target;
  for (let i = 0; i < 40 && !target; i++) { await wait(250); try { target = (await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json()).find((t) => t.type === 'page'); } catch {} }
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r));
  ws.addEventListener('message', (msg) => {
    const d = JSON.parse(msg.data);
    if (d.id && pending.has(d.id)) { const p = pending.get(d.id); pending.delete(d.id); d.error ? p.rej(new Error(d.error.message)) : p.res(d.result); }
    if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
  });
  await send('Page.enable'); await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 2200, height: 1500, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: `http://localhost:${PORT}/#flow` });
  await wait(2000);
  await ev(`document.querySelector('.tab[data-view=flow]')?.click()`);
  await wait(1500);
  const probe = fs.readFileSync(path.join(here, 'probe.js'), 'utf8');

  for (const c of cases) {
    const title = `${c.analysis.title || c.name} [lab ${Date.now()}]`;
    fs.writeFileSync(path.join(DATA, 'board.json'), JSON.stringify(c.board));
    fs.writeFileSync(path.join(DATA, 'analysis.json'), JSON.stringify({ ...c.analysis, title }));
    let ok = false;
    for (let i = 0; i < 120 && !ok; i++) { await wait(200); ok = await ev(`document.querySelector('#flow-title')?.textContent === ${JSON.stringify(title)}`); }
    // the page sometimes misses the live update (seen 2026-12-09): reload it once and look again
    if (!ok) {
      await send('Page.reload');
      await wait(2500);
      await ev(`document.querySelector('.tab[data-view=flow]')?.click()`);
      for (let i = 0; i < 60 && !ok; i++) { await wait(200); ok = await ev(`document.querySelector('#flow-title')?.textContent === ${JSON.stringify(title)}`); }
    }
    if (!ok) { console.log(`${c.name}: the page did not pick up the analysis${errors.length ? ` (page errors: ${errors.slice(-3).join(' / ')})` : ''}`); failed++; continue; }
    await wait(900);
    for (const dir of ['lr', 'tb']) {
      const now = await ev(`localStorage.getItem('loom.flow.dir') || 'lr'`);
      if (now !== dir) { await ev(`document.querySelector('#flow-orient').click()`); await wait(1600); }
      const errsBefore = errors.length;
      const r = await ev(probe);
      r.metrics.pageErrors = errors.length - errsBefore;
      if (DUMP) console.log(`dump ${dir}:`, await ev(`(() => {
        const plans = window.__loomRoutes; if (!plans) return 'no plans';
        const all = [...plans].map(([e, r]) => ({ k: e.from + '>' + e.to, r })).filter((x) => x.r && x.r.legs);
        const me = all.find((x) => x.k === ${JSON.stringify(DUMP)}); if (!me) return 'no such link';
        const leg = (r, l) => ({ c: +l.c.toFixed(1), a0: Math.round(Math.min(l.p0 * r.dir, l.p1 * r.dir)), a1: Math.round(Math.max(l.p0 * r.dir, l.p1 * r.dir)) });
        const mine = me.r.legs.map((l) => leg(me.r, l));
        const lo = Math.min(...mine.map((l) => l.a0)), hi = Math.max(...mine.map((l) => l.a1)), cs = mine.map((l) => l.c);
        const near = all.filter((x) => x !== me).flatMap((x) => x.r.legs.map((l) => ({ k: x.k, ...leg(x.r, l) }))).filter((l) => l.a1 > lo && l.a0 < hi && cs.some((c) => Math.abs(l.c - c) < 30));
        // cards and group borders within 40px of its lanes, across the flow (c) and along it (a)
        const V = me.r.V, fr = (x, y, w, h) => (V ? { a0: y, a1: y + h, c0: x, c1: x + w } : { a0: x, a1: x + w, c0: y, c1: y + h });
        const byC = (b) => b.a1 > lo && b.a0 < hi && cs.some((c) => c > b.c0 - 40 && c < b.c1 + 40);
        const cards = [...document.querySelectorAll('.fnode:not(.is-sub)')].map((n) => ({ id: n.dataset.id, ...fr(n.offsetLeft, n.offsetTop, n.offsetWidth, n.offsetHeight) })).filter(byC);
        const rings = [...document.querySelectorAll('g.ring')].map((g) => { const b = g.querySelector('.ring-line').getBBox(); return { id: g.dataset.group, ...fr(b.x, b.y, b.width, b.height) }; }).filter((b) => b.a1 > lo && b.a0 < hi && cs.some((c) => Math.abs(c - b.c0) < 40 || Math.abs(c - b.c1) < 40));
        const side = all.filter((x) => x !== me && [x.r.sp, x.r.ep].some((q) => q && [me.r.sp, me.r.ep].some((m) => m && m.id === q.id && m.side === q.side))).map((x) => ({ k: x.k, S: x.r.S.c, E: x.r.E.c, sp: x.r.sp.id + x.r.sp.side, ep: x.r.ep.id + x.r.ep.side }));
        return JSON.stringify({ S: me.r.S, E: me.r.E, sp: me.r.sp, ep: me.r.ep, dir: me.r.dir, legs: mine, cards, rings, sharingSides: side, turns: (me.r.turns || []).map((t) => ({ i: t.i, A: t.A, B: t.B, q: Math.round(t.q) })), near }, null, 1);
      })()`));
      const tag = `${c.name.replace(/[^\w-]+/g, '_')}-${dir}`;
      const res = { name: c.name, why: c.why, dir, ...r, shots: [] };
      if (SHOTS) {
        // the whole chart, then a close-up of each kind of issue (the first few of each)
        const b = await ev(`(() => { const els = [...document.querySelectorAll('.fnode, g.ring .ring-line, .edge-line')].map((e) => e.getBoundingClientRect()).filter((q) => q.width || q.height); return [Math.min(...els.map((q) => q.left)), Math.min(...els.map((q) => q.top)), Math.max(...els.map((q) => q.right)), Math.max(...els.map((q) => q.bottom))]; })()`);
        const pad = 20, w = b[2] - b[0] + 2 * pad, hgt = b[3] - b[1] + 2 * pad;
        res.full = await shot(`${tag}.png`, { x: b[0] - pad, y: b[1] - pad, width: w, height: hgt, scale: Math.min(1.5, 2600 / Math.max(w, hgt)) });
        const perKind = new Map();
        for (const is of [...r.issues].sort((p, q) => ORDER.indexOf(p.kind) - ORDER.indexOf(q.kind))) {
          const n = perKind.get(is.kind) || 0;
          if (n >= 3 || res.shots.length >= 14) continue;
          perKind.set(is.kind, n + 1);
          const { k, ox, oy } = r.map, cw = 260 * k, ch = 170 * k;
          const file = await shot(`${tag}-${res.shots.length}.png`, { x: ox + is.x * k - cw / 2, y: oy + is.y * k - ch / 2, width: cw, height: ch, scale: 2 / k });
          res.shots.push({ file, ...is });
        }
      }
      const hard = HARD.reduce((s, key) => s + (r.metrics[key] || 0), 0) + r.metrics.pageErrors;
      if (hard) failed++;
      results.push(res);
      const line = SHOW.filter((key) => r.metrics[key]).map((key) => `${key} ${r.metrics[key]}`).join(', ') || 'clean';
      console.log(`${hard ? 'FAIL' : ' ok '} ${c.name.padEnd(30)} ${dir}  ${r.metrics.links} links  ${line}${r.metrics.pageErrors ? `  page errors ${r.metrics.pageErrors}` : ''}`);
    }
  }
} catch (e) {
  console.error('FAILED:', e.message);
  failed++;
} finally {
  try { ws?.close(); } catch {}
  chrome.kill();
  server.kill();
}

// ---------- the report ----------
const total = (key) => results.reduce((s, r) => s + (r.metrics[key] || 0), 0);
const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify({ when: new Date().toISOString(), totals: Object.fromEntries(SHOW.map((k) => [k, total(k)])), results }, null, 1));
const html = `<!doctype html><meta charset="utf-8"><title>Line lab</title>
<style>body{background:#14110d;color:#e8dcc0;font:14px system-ui;margin:24px}h1,h2{font-family:Georgia,serif;font-variant:small-caps;color:#d8b46a}
table{border-collapse:collapse}td,th{border:1px solid #3a3022;padding:3px 7px;text-align:right}th{color:#c8a86a}td.bad{background:#4a1d17}td.name{text-align:left}
.case{border-top:1px solid #3a3022;margin-top:28px}.why{color:#a89878}.full{max-width:100%;border:1px solid #3a3022}.shots{display:flex;flex-wrap:wrap;gap:10px}
.shots figure{margin:0;width:300px}.shots img{width:300px;border:1px solid #5a4a2c}figcaption{font-size:12px;color:#c8b898}</style>
<h1>Line lab</h1><p>${esc(new Date().toLocaleString('en-GB'))} · hard rules: ${HARD.join(', ')}</p>
<table><tr><th>scenario</th><th>layout</th><th>links</th>${SHOW.map((k) => `<th>${k}</th>`).join('')}</tr>
${results.map((r) => `<tr><td class="name"><a href="#${esc(r.name)}-${r.dir}">${esc(r.name)}</a></td><td>${r.dir}</td><td>${r.metrics.links}</td>${SHOW.map((k) => `<td class="${r.metrics[k] && k !== 'crossings' ? 'bad' : ''}">${r.metrics[k] || ''}</td>`).join('')}</tr>`).join('')}
<tr><th class="name">total</th><th></th><th></th>${SHOW.map((k) => `<th>${total(k)}</th>`).join('')}</tr></table>
${results.map((r) => `<div class="case" id="${esc(r.name)}-${r.dir}"><h2>${esc(r.name)} · ${r.dir === 'lr' ? 'left to right' : 'top down'}</h2><p class="why">${esc(r.why)}</p>
${r.full ? `<img class="full" src="${r.full}">` : ''}<div class="shots">${r.shots.map((s) => `<figure><img src="${s.file}"><figcaption><b>${esc(s.kind)}</b> ${esc(s.link)} ${esc(s.note)}</figcaption></figure>`).join('')}</div></div>`).join('')}`;
fs.writeFileSync(path.join(OUT, 'report.html'), html);
console.log(`\ntotals: ${SHOW.map((k) => `${k} ${total(k)}`).join(', ')}`);
console.log(`report: ${path.join(OUT, 'report.html')}`);
process.exitCode = failed ? 1 : 0;
