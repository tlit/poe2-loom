// Loom server: static files, board persistence, image uploads, passive-tree imports,
// and a bridge to Claude Code (headless) for the Analyse button and the Counsel chat.
// Zero dependencies. Binds to 127.0.0.1 only.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { normaliseTree, parseTreeText, fetchText, pobTreeUrl, listPobVersions, summariseAllocation, slug } from './lib/tree.mjs';
import { analysisPrompt, chatPrompt } from './lib/prompts.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const DATA = path.resolve(process.env.LOOM_DATA || path.join(ROOT, 'data'));
const IMAGES = path.join(DATA, 'images');
const TREES = path.join(DATA, 'trees');
const PORT = Number(process.env.PORT || 4712);
const BOOT = crypto.randomUUID();
for (const d of [DATA, IMAGES, TREES]) fs.mkdirSync(d, { recursive: true });

const F = {
  board: path.join(DATA, 'board.json'),
  analysis: path.join(DATA, 'analysis.json'),
  readings: path.join(DATA, 'readings.json'),
  chat: path.join(DATA, 'chat.json'),
  codex: path.join(DATA, 'codex.json'),
};
const CODEX_ICONS = path.join(DATA, 'codex-icons');
const DEFAULT_BOARD = { name: 'Untitled build', cards: [], split: 0.5, trees: {}, activeTree: null };

const ANALYSE_TOOLS = ['Read', 'Glob', 'Grep', 'WebSearch', 'WebFetch', 'Bash(node tools/tree-search.mjs:*)', 'Bash(node tools/poe2db.mjs:*)', 'Bash(node tools/poeninja.mjs:*)'];
const CHAT_TOOLS = ['Read', 'Glob', 'Grep', 'Edit', 'Write', 'WebSearch', 'WebFetch', 'Bash(node tools/tree-ingest.mjs:*)', 'Bash(node tools/tree-search.mjs:*)', 'Bash(node tools/poe2db.mjs:*)', 'Bash(node tools/poeninja.mjs:*)'];

// ---------- small helpers ----------
const readJson = (file, fallback) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; } };
function writeJson(file, value) {
  const text = JSON.stringify(value, null, 1);
  const tmp = `${file}.${process.pid}.tmp`;
  try { fs.writeFileSync(tmp, text, 'utf8'); fs.renameSync(tmp, file); }
  catch { fs.writeFileSync(file, text, 'utf8'); try { fs.unlinkSync(tmp); } catch { /* gone */ } }
  return text;
}
const sha = (s) => crypto.createHash('sha1').update(s).digest('hex');
const send = (res, code, body, type = 'application/json') => {
  const out = type === 'application/json' ? JSON.stringify(body) : body;
  res.writeHead(code, { 'Content-Type': `${type}; charset=utf-8`, 'Cache-Control': 'no-store' });
  res.end(out);
};
function readBody(req, limit = 40 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = []; let n = 0;
    req.on('data', (c) => { n += c.length; if (n > limit) { reject(new Error('Too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
const jsonBody = async (req) => { const b = await readBody(req); return b.length ? JSON.parse(b.toString('utf8')) : {}; };

// ---------- live events (SSE) ----------
const clients = new Set();
function broadcast(msg) {
  const line = `data: ${JSON.stringify(msg)}\n\n`;
  for (const res of clients) res.write(line);
}

let lastBoardHash = fs.existsSync(F.board) ? sha(fs.readFileSync(F.board, 'utf8')) : '';
const debounced = new Map();
const soon = (key, fn, ms = 150) => { clearTimeout(debounced.get(key)); debounced.set(key, setTimeout(fn, ms)); };

fs.watch(PUBLIC, { recursive: true }, () => soon('reload', () => broadcast({ type: 'reload' })));
fs.watch(DATA, (_, name) => {
  if (!name || name.endsWith('.tmp')) return;
  if (name === 'board.json') soon('board', () => {
    try {
      const h = sha(fs.readFileSync(F.board, 'utf8'));
      if (h !== lastBoardHash) { lastBoardHash = h; broadcast({ type: 'board' }); } // edited outside the page
    } catch { /* mid-write */ }
  });
  if (name === 'analysis.json' || name === 'readings.json') soon('analysis', () => broadcast({ type: 'analysis' }));
  if (name === 'codex.json') soon('codex', () => broadcast({ type: 'codex' }), 400);
});
fs.watch(TREES, () => soon('trees', () => broadcast({ type: 'trees' }), 400));

// ---------- Claude Code bridge ----------
let claudeBin;
function findClaude() {
  if (claudeBin !== undefined) return claudeBin;
  const cands = [];
  if (process.env.CLAUDE_BIN) cands.push(process.env.CLAUDE_BIN);
  const names = process.platform === 'win32' ? ['claude.exe', 'claude.cmd'] : ['claude'];
  for (const dir of (process.env.PATH || '').split(path.delimiter)) for (const n of names) cands.push(path.join(dir, n));
  for (const n of names) cands.push(path.join(os.homedir(), '.local', 'bin', n));
  try {
    const ext = path.join(os.homedir(), '.vscode', 'extensions');
    for (const d of fs.readdirSync(ext).filter((x) => x.startsWith('anthropic.claude-code')).sort().reverse()) {
      cands.push(path.join(ext, d, 'resources', 'native-binary', names[0]));
    }
  } catch { /* no VS Code */ }
  claudeBin = cands.find((c) => { try { return fs.statSync(c).isFile(); } catch { return false; } }) || null;
  return claudeBin;
}

let run = null; // { kind, child, log, startedAt, stopped }
function runEvent(kind, ev) {
  if (run && run.kind === kind) { run.log.push(ev); if (run.log.length > 300) run.log.shift(); }
  broadcast({ type: 'run', kind, ev });
}

function describeTool(name, input = {}) {
  const base = (p) => (p ? path.basename(String(p)) : '');
  switch (name) {
    case 'Read': return `Reading ${base(input.file_path)}`;
    case 'Glob': return `Looking for ${input.pattern || 'files'}`;
    case 'Grep': return `Searching for "${String(input.pattern || '').slice(0, 60)}"`;
    case 'WebSearch': return `Searching the web: ${String(input.query || '').slice(0, 80)}`;
    case 'WebFetch': { try { return `Fetching ${new URL(input.url).host}`; } catch { return 'Fetching a page'; } }
    case 'Edit': case 'Write': return `Editing ${base(input.file_path)}`;
    case 'Bash': return `Running ${String(input.command || '').slice(0, 80)}`;
    default: return name;
  }
}

function claudeRun({ kind, prompt, tools, resume }) {
  return new Promise((resolve) => {
    const bin = findClaude();
    if (!bin) return resolve({ isError: true, text: 'Claude Code CLI was not found. Install it, or set CLAUDE_BIN to the path of claude.exe, then restart Loom.' });
    const args = ['-p', '--output-format', 'stream-json', '--verbose', '--permission-mode', 'acceptEdits'];
    if (resume) args.push('--resume', resume);
    if (process.env.LOOM_MODEL) args.push('--model', process.env.LOOM_MODEL);
    args.push('--allowedTools', tools.join(','));
    const env = { ...process.env };
    for (const k of ['CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_CODE_SSE_PORT']) delete env[k];
    const shell = /\.(cmd|bat)$/i.test(bin);
    const q = (a) => (shell && /[\s()*&|<>^"]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a);
    const child = spawn(shell ? `"${bin}"` : bin, args.map(q), { cwd: ROOT, env, windowsHide: true, shell });
    if (run) run.child = child;

    let buf = '', stderr = '', sessionId = null, final = null;
    const texts = [], toolNotes = [];
    const handle = (ev) => {
      if (ev.session_id) sessionId = ev.session_id;
      if (ev.type === 'assistant') {
        for (const block of ev.message?.content || []) {
          if (block.type === 'text' && block.text?.trim()) { texts.push(block.text); runEvent(kind, { type: 'text', text: block.text }); }
          if (block.type === 'tool_use') { const note = describeTool(block.name, block.input); toolNotes.push(note); runEvent(kind, { type: 'tool', text: note }); }
        }
      } else if (ev.type === 'result') final = ev;
    };
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (!line) continue;
        try { handle(JSON.parse(line)); } catch { /* not an event line */ }
      }
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (d) => { stderr = (stderr + d).slice(-4000); });
    child.on('error', (e) => resolve({ isError: true, text: `Could not start Claude Code: ${e.message}` }));
    child.on('close', (code) => {
      const isError = final ? !!final.is_error : code !== 0;
      resolve({
        text: (typeof final?.result === 'string' && final.result) || texts[texts.length - 1] || (isError ? stderr.trim() : ''),
        allText: texts, toolNotes, sessionId, isError, stderr, cost: final?.total_cost_usd,
      });
    });
    child.stdin.on('error', () => { /* child exited early */ });
    child.stdin.end(prompt, 'utf8');
  });
}

function extractJson(text) {
  const t = String(text || '');
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/);
  for (const cand of [t, fence?.[1], t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)]) {
    if (!cand) continue;
    try { const v = JSON.parse(cand.trim()); if (v && typeof v === 'object') return v; } catch { /* next */ }
  }
  return null;
}

const listTrees = () => fs.readdirSync(TREES).filter((f) => f.endsWith('.json')).map((f) => {
  const t = readJson(path.join(TREES, f), null);
  return t && { id: t.id, label: t.label, era: t.era, source: t.source, importedAt: t.importedAt, counts: t.counts };
}).filter(Boolean).sort((a, b) => String(a.importedAt).localeCompare(String(b.importedAt)));

function chatTail(chat, n = 10) {
  return chat.messages.slice(-n).map((m) => `${m.role === 'user' ? 'Player' : 'Claude'}: ${m.text.slice(0, 700)}`).join('\n');
}

async function doAnalyse() {
  const kind = 'analyse';
  runEvent(kind, { type: 'start' });
  try {
    const board = readJson(F.board, DEFAULT_BOARD);
    const readings = readJson(F.readings, {});
    const treeSummaries = [];
    for (const [id, alloc] of Object.entries(board.trees || {})) {
      if (!alloc?.allocated?.length) continue;
      const tree = readJson(path.join(TREES, `${slug(id)}.json`), null);
      if (tree) treeSummaries.push(summariseAllocation(tree, alloc));
    }
    const prompt = analysisPrompt({ board, readings, imagesDir: IMAGES, treeSummaries, chatTail: chatTail(readJson(F.chat, { messages: [] })) });
    const r = await claudeRun({ kind, prompt, tools: ANALYSE_TOOLS });
    if (run?.stopped) return runEvent(kind, { type: 'error', text: 'Stopped.' });
    if (r.isError) return runEvent(kind, { type: 'error', text: r.text || 'Claude Code returned an error.' });
    const parsed = extractJson(r.text) || r.allText?.map(extractJson).filter(Boolean).pop();
    if (!parsed || !Array.isArray(parsed.nodes)) {
      fs.writeFileSync(path.join(DATA, 'analysis.raw.txt'), r.text || '', 'utf8');
      return runEvent(kind, { type: 'error', text: 'The analysis came back in a shape I could not read. The raw reply is saved in data/analysis.raw.txt.' });
    }
    // remember what each image says, so the next pass is faster
    const byId = new Map(board.cards.map((c) => [c.id, c]));
    for (const rd of parsed.readings || []) {
      const card = byId.get(rd.card);
      if (card?.src) readings[path.basename(card.src)] = { name: rd.name, type: rd.type, text: rd.text };
    }
    writeJson(F.readings, readings);
    parsed.at = Date.now();
    parsed.cost = r.cost;
    writeJson(F.analysis, parsed);
    runEvent(kind, { type: 'done' });
  } catch (e) {
    runEvent(kind, { type: 'error', text: e.message });
  } finally { run = null; }
}

async function doChat(message) {
  const kind = 'chat';
  const chat = readJson(F.chat, { sessionId: null, messages: [] });
  chat.messages.push({ role: 'user', text: message, ts: Date.now() });
  writeJson(F.chat, chat);
  runEvent(kind, { type: 'start', text: message });
  try {
    const prompt = chatPrompt({ message, board: readJson(F.board, DEFAULT_BOARD), analysis: readJson(F.analysis, null), trees: listTrees(), dataDir: path.relative(ROOT, DATA) || 'data' });
    let r = await claudeRun({ kind, prompt, tools: CHAT_TOOLS, resume: chat.sessionId });
    if (r.isError && chat.sessionId && !run?.stopped && !r.allText?.length) {
      // the saved session is gone: start a fresh one, carrying the recent thread
      chat.sessionId = null;
      r = await claudeRun({ kind, prompt: `Earlier in this conversation:\n${chatTail({ messages: chat.messages.slice(0, -1) })}\n\n${prompt}`, tools: CHAT_TOOLS });
    }
    const stopped = !!run?.stopped;
    chat.messages.push({
      role: 'assistant', ts: Date.now(), tools: r.toolNotes || [], error: r.isError && !stopped,
      text: (r.allText?.length ? r.allText.join('\n\n') : r.text) || (stopped ? '(stopped)' : '(no reply)'),
    });
    if (r.sessionId && !r.isError) chat.sessionId = r.sessionId;
    writeJson(F.chat, chat);
    runEvent(kind, { type: 'done' });
  } catch (e) {
    runEvent(kind, { type: 'error', text: e.message });
  } finally { run = null; }
}

// ---------- HTTP ----------
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.avif': 'image/avif', '.ico': 'image/x-icon' };
const IMG_EXT = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif', 'image/avif': '.avif' };

function serveFile(res, base, rel) {
  const file = path.resolve(base, `.${path.sep}${rel}`);
  if (!file.startsWith(base + path.sep)) return send(res, 403, { error: 'Forbidden' });
  fs.readFile(file, (err, buf) => {
    if (err) return send(res, 404, { error: 'Not found' });
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(buf);
  });
}

const HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`]);

async function route(req, res) {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const p = decodeURIComponent(url.pathname);
  const m = req.method;

  // Only this machine's own page may talk to the server (it can run Claude Code).
  if (!HOSTS.has(req.headers.host)) return send(res, 403, { error: 'Forbidden host' });
  const origin = req.headers.origin;
  if (origin && !HOSTS.has(origin.replace(/^http:\/\//, ''))) return send(res, 403, { error: 'Forbidden origin' });
  if (m !== 'GET' && !origin && req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin') return send(res, 403, { error: 'Forbidden' });

  if (p === '/api/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
    res.write(`data: ${JSON.stringify({ type: 'hello', boot: BOOT })}\n\n`);
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }
  if (p === '/api/status') return send(res, 200, { boot: BOOT, claude: !!findClaude(), run: run ? { kind: run.kind, log: run.log, startedAt: run.startedAt } : null });

  if (p === '/api/board' && m === 'GET') return send(res, 200, { ...DEFAULT_BOARD, ...readJson(F.board, {}) });
  if (p === '/api/board' && m === 'PUT') {
    const { board, clientId } = await jsonBody(req);
    if (!board || !Array.isArray(board.cards)) return send(res, 400, { error: 'Bad board' });
    lastBoardHash = sha(writeJson(F.board, board));
    broadcast({ type: 'board', origin: clientId });
    return send(res, 200, { ok: true });
  }
  if (p === '/api/upload' && m === 'POST') {
    const ext = IMG_EXT[(req.headers['content-type'] || '').split(';')[0]];
    if (!ext) return send(res, 415, { error: 'Images only (png, jpg, webp, gif, avif)' });
    const buf = await readBody(req);
    const name = crypto.createHash('sha1').update(buf).digest('hex').slice(0, 16) + ext;
    const file = path.join(IMAGES, name);
    if (!fs.existsSync(file)) fs.writeFileSync(file, buf);
    return send(res, 200, { src: `/images/${name}` });
  }
  if (p.startsWith('/images/') && m === 'GET') return serveFile(res, IMAGES, p.slice('/images/'.length));

  if (p === '/api/codex' && m === 'GET') return send(res, 200, readJson(F.codex, { version: 1, entries: {} }));
  if (p.startsWith('/codex-icons/') && m === 'GET') return serveFile(res, CODEX_ICONS, p.slice('/codex-icons/'.length));

  if (p === '/api/analysis' && m === 'GET') return send(res, 200, { analysis: readJson(F.analysis, null), readings: readJson(F.readings, {}) });
  if (p === '/api/analyse' && m === 'POST') {
    if (run) return send(res, 409, { error: `Claude is busy (${run.kind}).` });
    run = { kind: 'analyse', log: [], startedAt: Date.now() };
    doAnalyse();
    return send(res, 202, { ok: true });
  }
  if (p === '/api/chat' && m === 'GET') return send(res, 200, { messages: readJson(F.chat, { messages: [] }).messages });
  if (p === '/api/chat' && m === 'POST') {
    const { message } = await jsonBody(req);
    if (!message?.trim()) return send(res, 400, { error: 'Empty message' });
    if (run) return send(res, 409, { error: `Claude is busy (${run.kind}).` });
    run = { kind: 'chat', log: [], startedAt: Date.now() };
    doChat(message.trim());
    return send(res, 202, { ok: true });
  }
  if (p === '/api/chat/reset' && m === 'POST') {
    if (run?.kind === 'chat') return send(res, 409, { error: 'Wait for the reply, or stop it first.' });
    writeJson(F.chat, { sessionId: null, messages: [] });
    return send(res, 200, { ok: true });
  }
  if (p === '/api/stop' && m === 'POST') {
    if (run?.child) { run.stopped = true; run.child.kill(); }
    return send(res, 200, { ok: true });
  }

  if (p === '/api/trees' && m === 'GET') return send(res, 200, { trees: listTrees() });
  if (p === '/api/trees/pob-versions' && m === 'GET') return send(res, 200, { versions: await listPobVersions() });
  if (p === '/api/trees/import' && m === 'POST') {
    const b = await jsonBody(req);
    let text, source;
    if (b.source === 'pob') { source = pobTreeUrl(String(b.version)); text = await fetchText(source); }
    else if (b.source === 'url') { source = String(b.url); text = await fetchText(source); }
    else { source = b.filename || 'pasted'; text = String(b.text || ''); }
    const label = (b.label || (b.source === 'pob' ? String(b.version).replace('_', '.') : 'Imported tree')).trim();
    const tree = normaliseTree(parseTreeText(text), { label, id: slug(label), era: b.era, source });
    fs.writeFileSync(path.join(TREES, `${tree.id}.json`), JSON.stringify(tree), 'utf8');
    return send(res, 200, { ok: true, id: tree.id, counts: tree.counts });
  }
  const tm = p.match(/^\/api\/trees\/([a-z0-9-]+)$/);
  if (tm && m === 'GET') return serveFile(res, TREES, `${tm[1]}.json`);
  if (tm && m === 'DELETE') { try { fs.unlinkSync(path.join(TREES, `${tm[1]}.json`)); } catch { /* already gone */ } return send(res, 200, { ok: true }); }

  if (m === 'GET') return serveFile(res, PUBLIC, p === '/' ? 'index.html' : p.slice(1));
  send(res, 404, { error: 'Not found' });
}

const server = http.createServer((req, res) => {
  route(req, res).catch((e) => { if (!res.headersSent) send(res, 500, { error: e.message }); else res.end(); });
});
function openBrowser(url) {
  const cmd = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  spawn(cmd[0], cmd[1], { detached: true, stdio: 'ignore' }).unref();
}
server.on('error', (e) => {
  const url = `http://localhost:${PORT}`;
  if (e.code === 'EADDRINUSE') {
    // Already running: that is fine, just show it.
    console.log(`Loom is already running at ${url}. Opening it.`);
    openBrowser(url);
    setTimeout(() => process.exit(0), 300);
    return;
  }
  console.error(e.message);
  process.exitCode = 1;
});
server.listen(PORT, '127.0.0.1', () => {
  const url = `http://localhost:${PORT}`;
  console.log(`Loom is up: ${url}\n  data:   ${DATA}\n  claude: ${findClaude() || 'NOT FOUND (set CLAUDE_BIN)'}`);
  if (process.argv.includes('--open')) openBrowser(url);
});
