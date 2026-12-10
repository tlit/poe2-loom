// Flow shots: draw analyses in a sandbox Loom (port 4790, a temp copy of data/) and photograph them with headless
// Chrome. Used by the Guild's report tools.
//
//   await withFlow({ shots: dir }, async (f) => {
//     await f.draw(analysis);                         // waits until Flow shows it
//     await f.shoot('name', f.rect('.fnode'), 1.2);    // -> 'shots/name.webp'
//     const notes = await f.notes();                  // [{ id: 'gap:0', targets: [...] }]
//     await f.closeup('name', note);                  // the note, its cards and its opened tooltip
//   });
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 4790, CDP = 9356;
const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome'].find((p) => fs.existsSync(p));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export async function withFlow({ shots }, fn) {
  if (!CHROME) throw new Error('Chrome not found.');
  const OUT = path.join(os.tmpdir(), 'loom-flowshots'), DATA = path.join(OUT, 'data');
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(shots, { recursive: true });
  fs.cpSync(path.join(ROOT, 'data'), DATA, { recursive: true, filter: (s) => !s.includes(`${path.sep}guild${path.sep}`) && !s.includes(`${path.sep}variants${path.sep}`) });
  fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ agent: 'paste', connected: 'paste', variant: 'main' }));
  const up = async () => { try { return (await fetch(`http://localhost:${PORT}/api/board`)).ok; } catch { return false; } };
  if (await up()) throw new Error(`Something is already listening on :${PORT}.`);
  const server = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), LOOM_DATA: DATA }, stdio: 'ignore' });
  const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', `--remote-debugging-port=${CDP}`, `--user-data-dir=${path.join(OUT, 'chrome')}`, 'about:blank'], { stdio: 'ignore' });
  let ws, seq = 0; const pending = new Map();
  const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => { const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
  const rect = (sel) => ev(`(() => { const rs = [...document.querySelectorAll(${JSON.stringify(sel)})].map((e) => e.getBoundingClientRect()).filter((q) => q.width && q.height); if (!rs.length) return null; const x0 = Math.min(...rs.map((q) => q.left)), y0 = Math.min(...rs.map((q) => q.top)); return { x: x0 + scrollX, y: y0 + scrollY, width: Math.max(...rs.map((q) => q.right)) - x0, height: Math.max(...rs.map((q) => q.bottom)) - y0 }; })()`);
  const grow = (r, p, minW = 0, minH = 0) => { const w = Math.max(r.width + 2 * p, minW), h = Math.max(r.height + 2 * p, minH); return { x: Math.max(0, r.x + r.width / 2 - w / 2), y: Math.max(0, r.y + r.height / 2 - h / 2), width: w, height: h }; };
  const shoot = async (name, clip, scale) => {
    const r = await send('Page.captureScreenshot', { format: 'png', clip: { ...clip, scale }, captureBeyondViewport: true });
    const png = path.join(OUT, `${name}.png`), webp = path.join(shots, `${name}.webp`);
    fs.writeFileSync(png, Buffer.from(r.data, 'base64'));
    if (spawnSync('magick', [png, '-quality', '84', webp]).status === 0) return `shots/${name}.webp`;
    fs.copyFileSync(png, path.join(shots, `${name}.png`));
    return `shots/${name}.png`;
  };
  const flowTab = () => ev(`document.querySelector('.tab[data-view=flow]')?.click()`);
  const showing = (title) => ev(`document.querySelector('#flow-title')?.textContent === ${JSON.stringify(title)}`);
  const f = {
    ev, rect, grow, shoot,
    async draw(analysis, board = null) {
      const title = `${analysis.title || 'Chart'} [${Date.now()}]`;
      fs.writeFileSync(path.join(DATA, 'board.json'), JSON.stringify(board || { name: title, cards: [], gear: [], layout: 'scrapbook', trees: {} }));
      fs.writeFileSync(path.join(DATA, 'analysis.json'), JSON.stringify({ keywords: [], avoid: [], gaps: [], untapped: [], changes: [], gotchas: [], next: [], questions: [], ...analysis, title }));
      let ok = false;
      for (let i = 0; i < 100 && !ok; i++) { await wait(200); ok = await showing(title); }
      if (!ok) { await send('Page.reload'); await wait(2500); await flowTab(); for (let i = 0; i < 60 && !ok; i++) { await wait(200); ok = await showing(title); } }
      if (ok) await wait(1200);
      return ok;
    },
    async whole(name) {
      const r = await rect('.fnode, .fnote, g.ring .ring-line, .edge-line');
      const big = grow(r, 24);
      return shoot(name, big, Math.min(1.25, 2400 / Math.max(big.width, big.height)));
    },
    notes: () => ev(`[...document.querySelectorAll('.fnote')].map((e) => ({ id: e.dataset.note, targets: (e.dataset.targets || '').split(' ').filter(Boolean) }))`),
    async closeup(name, note) {
      const q = `.fnote[data-note="${note.id}"]`;
      await ev(`(() => { const e = document.querySelector('${q}'); e?.dispatchEvent(new MouseEvent('mouseenter')); e?.onmouseenter?.(); })()`);
      await wait(450);
      const r = await rect([q, ...note.targets.map((t) => `.fnode[data-id="${t}"]`), '.fnote-tip'].join(', '));
      const file = r ? await shoot(name, grow(r, 26, 520, 300), 1.6) : null;
      await ev(`(() => { const e = document.querySelector('${q}'); e?.dispatchEvent(new MouseEvent('mouseleave')); e?.onmouseleave?.(); })()`);
      await wait(200);
      return file;
    },
    async cards(name, ids) {
      const r = await rect(ids.map((t) => `.fnode[data-id="${t}"]`).join(', '));
      return r ? shoot(name, grow(r, 40, 520, 300), 1.6) : null;
    },
  };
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
    await ev(`localStorage.setItem('loom.flow.dir', 'lr')`);
    await flowTab();
    await wait(1200);
    return await fn(f);
  } finally { try { ws?.close(); } catch {} chrome.kill(); server.kill(); }
}
