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
import { analysisPrompt, chatPrompt, pasteChatPrompt, aboutCard } from './lib/prompts.mjs';
import { KINDS, itemOf, resolveDisplay, resolvePrompt, parseProposal, applyProposal, applySuggestion, guardSuggestions } from './lib/loose-ends.mjs';
import { promoteBuild } from './lib/guild.mjs';
import { AGENTS, available, resolveAgent, runAgent, stopChild, signInStatus, openSignIn } from './lib/agents.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const DATA = path.resolve(process.env.LOOM_DATA || path.join(ROOT, 'data'));
const IMAGES = path.join(DATA, 'images');
const TREES = path.join(DATA, 'trees');
let PORT = Number(process.env.PORT || 4712);
const APP = process.argv.includes('--app'); // standalone: own window, quits when it closes
const BOOT = crypto.randomUUID();
// Build variants: a branch of the build keeps its own board, analysis and Counsel thread under
// data/variants/<id>/. Images, readings, the Codex, trees and settings are shared. "main" is data/ itself.
const VARIANTS = path.join(DATA, 'variants');
for (const d of [DATA, IMAGES, TREES, VARIANTS]) fs.mkdirSync(d, { recursive: true });

const SETTINGS = path.join(DATA, 'settings.json');
const readSettings = () => { try { return { agent: 'auto', variant: 'main', ...JSON.parse(fs.readFileSync(SETTINGS, 'utf8')) }; } catch { return { agent: 'auto', variant: 'main' }; } };
const VARIANT_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
const variantDir = (id) => (!id || id === 'main' || !VARIANT_ID.test(String(id)) ? DATA : path.join(VARIANTS, id));
function activeVariant() {
  const v = readSettings().variant;
  return v && v !== 'main' && VARIANT_ID.test(String(v)) && fs.existsSync(path.join(VARIANTS, v, 'board.json')) ? v : 'main';
}
const F = {
  get board() { return path.join(variantDir(activeVariant()), 'board.json'); },
  get analysis() { return path.join(variantDir(activeVariant()), 'analysis.json'); },
  get chat() { return path.join(variantDir(activeVariant()), 'chat.json'); },
  readings: path.join(DATA, 'readings.json'),
  codex: path.join(DATA, 'codex.json'),
  settings: SETTINGS,
};
const CODEX_ICONS = path.join(DATA, 'codex-icons');
const DEFAULT_BOARD = { name: 'Untitled build', cards: [], trees: {}, activeTree: null };
// The Guild's lessons (tools/guild.mjs rewrites this after every round), read fresh for each run so a new round's
// lessons reach Analyse and Counsel with no restart.
const readLessons = () => readJson(path.join(DATA, 'guild', 'lessons.json'), null);

const ANALYSE_TOOLS = ['Read', 'Glob', 'Grep', 'WebSearch', 'WebFetch', 'Bash(node tools/tree-search.mjs:*)', 'Bash(node tools/poe2db.mjs:*)', 'Bash(node tools/poeninja.mjs:*)'];
// a resolve run researches and proposes; the player applies, so it gets no Edit or Write
const RESOLVE_TOOLS = ANALYSE_TOOLS;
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
class BadRequest extends Error {}
const jsonBody = async (req) => {
  const b = await readBody(req);
  if (!b.length) return {};
  let v;
  try { v = JSON.parse(b.toString('utf8')); } catch { throw new BadRequest('The request body is not valid JSON.'); }
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new BadRequest('The request body must be a JSON object.');
  return v;
};

// ---------- live events (SSE) ----------
const clients = new Set();
function broadcast(msg) {
  const line = `data: ${JSON.stringify(msg)}\n\n`;
  for (const res of clients) res.write(line);
}

let lastBoardHash = fs.existsSync(F.board) ? sha(fs.readFileSync(F.board, 'utf8')) : '';
const debounced = new Map();
const soon = (key, fn, ms = 150) => { clearTimeout(debounced.get(key)); debounced.set(key, setTimeout(fn, ms)); };

fs.watch(PUBLIC, { recursive: true }, () => soon('reload', () => broadcast({ type: 'reload' }), 450));
// Recursive, so edits inside the active variant's folder are seen too; only the active files matter.
fs.watch(DATA, { recursive: true }, (_, name) => {
  if (!name || name.endsWith('.tmp')) return;
  const full = path.join(DATA, name);
  if (full === F.board) soon('board', () => {
    try {
      const h = sha(fs.readFileSync(F.board, 'utf8'));
      if (h !== lastBoardHash) { lastBoardHash = h; broadcast({ type: 'board' }); } // edited outside the page
    } catch { /* mid-write */ }
  });
  if (full === F.analysis || full === F.readings) soon('analysis', () => broadcast({ type: 'analysis' }));
  if (full === F.codex) soon('codex', () => broadcast({ type: 'codex' }), 400);
});

// ---------- variants ----------
function listVariants() {
  const main = readJson(path.join(DATA, 'board.json'), DEFAULT_BOARD);
  const out = [{ id: 'main', name: main.name || 'Untitled build', from: null, createdAt: null }];
  for (const id of fs.readdirSync(VARIANTS).sort()) {
    const dir = path.join(VARIANTS, id);
    if (!fs.existsSync(path.join(dir, 'board.json'))) continue;
    const meta = readJson(path.join(dir, 'variant.json'), {});
    out.push({ id, name: readJson(path.join(dir, 'board.json'), {}).name || id, from: meta.from || 'main', createdAt: meta.createdAt || null });
  }
  return { active: activeVariant(), variants: out };
}
function setVariant(id) {
  writeJson(F.settings, { ...readSettings(), variant: id });
  lastBoardHash = fs.existsSync(F.board) ? sha(fs.readFileSync(F.board, 'utf8')) : '';
  broadcast({ type: 'variant', active: activeVariant() });
}
// Copy the board, the reading and the Counsel thread (as text, not the agent session) into a new folder.
function branchVariant(name, from) {
  const src = variantDir(from);
  const base = slug(name) === 'main' ? 'main-2' : slug(name) || 'variant';
  let id = base, n = 2;
  while (fs.existsSync(path.join(VARIANTS, id))) id = `${base}-${n++}`;
  const dir = path.join(VARIANTS, id);
  fs.mkdirSync(dir, { recursive: true });
  writeJson(path.join(dir, 'board.json'), { ...DEFAULT_BOARD, ...readJson(path.join(src, 'board.json'), {}), name });
  const analysis = readJson(path.join(src, 'analysis.json'), null);
  if (analysis) writeJson(path.join(dir, 'analysis.json'), { ...analysis, branchedFrom: from || 'main', branchedAt: Date.now() });
  const chat = readJson(path.join(src, 'chat.json'), { messages: [] });
  writeJson(path.join(dir, 'chat.json'), { sessionId: null, sessionAgent: null, messages: chat.messages || [] });
  writeJson(path.join(dir, 'variant.json'), { id, name, from: from || 'main', createdAt: Date.now() });
  return id;
}
fs.watch(TREES, () => soon('trees', () => broadcast({ type: 'trees' }), 400));

// ---------- the agent (Claude Code, Codex, or copy-and-paste) ----------
const settings = readSettings;
const currentAgent = () => resolveAgent(settings().agent);
function agentStatus() {
  const have = available();
  return { choice: settings().agent, agent: currentAgent(), claude: !!have.claude, codex: !!have.codex, labels: AGENTS };
}

// Loom is no use without someone to do the thinking: the page holds everything back until the player has signed
// in to Claude Code or Codex, or chosen copy-and-paste. "connected" says which of those the player confirmed.
let signIn = null, signInAt = 0;
async function connectStatus(fresh = false) {
  if (fresh || !signIn || Date.now() - signInAt > 30000) { signIn = await signInStatus(); signInAt = Date.now(); }
  const s = settings();
  const ok = { claude: signIn.claude.signedIn, codex: signIn.codex.signedIn, paste: s.connected === 'paste' };
  const agent = s.agent === 'auto' ? (ok.claude ? 'claude' : ok.codex ? 'codex' : null) : s.agent;
  return { ...signIn, choice: s.agent, connected: s.connected || null, ready: !!agent && !!ok[agent], agent };
}

let run = null; // { kind, child, log, startedAt, stopped }
function runEvent(kind, ev) {
  if (run && run.kind === kind) { run.log.push(ev); if (run.log.length > 300) run.log.shift(); }
  broadcast({ type: 'run', kind, ev });
}
function agentRun({ kind, agent, prompt, tools, resume, images }) {
  return runAgent(agent, { cwd: ROOT, prompt, tools, resume, images, onEvent: (ev) => runEvent(kind, ev), onChild: (child) => { if (run) run.child = child; } });
}

// Codex has no per-tool allowlist, so after an Analyse run check that the app itself was left alone.
const APP_FILES = ['server.mjs', 'CLAUDE.md', 'AGENTS.md', 'lib', 'public', 'tools'];
function appFingerprint() {
  const h = crypto.createHash('sha1');
  const walk = (p) => {
    let st; try { st = fs.statSync(p); } catch { return; }
    if (st.isDirectory()) { for (const n of fs.readdirSync(p).sort()) walk(path.join(p, n)); return; }
    h.update(`${p}|${st.size}|${st.mtimeMs}\n`);
  };
  for (const f of APP_FILES) walk(path.join(ROOT, f));
  return h.digest('hex');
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
  return chat.messages.slice(-n).map((m) => `${m.role === 'user' ? 'Player' : 'Claude'}: ${m.about ? `[about the card "${m.about.label}"] ` : ''}${m.text.slice(0, 700)}`).join('\n');
}

// Image cards to attach for agents that cannot open files themselves: unread ones first, at most 12.
function boardImages(board, readings) {
  const imgs = board.cards.filter((c) => c.type === 'image' && c.src).map((c) => path.basename(c.src));
  const order = [...imgs.filter((f) => !readings[f]), ...imgs.filter((f) => readings[f])];
  return [...new Set(order)].slice(0, 12).map((f) => path.join(IMAGES, f)).filter((f) => fs.existsSync(f));
}

// Drop what the Flow view cannot draw: entries that are not objects, nodes without an id, links to nowhere.
// A node with no label takes its id as one.
function cleanAnalysis(a) {
  a.nodes = a.nodes.filter((n) => n && typeof n === 'object' && (typeof n.id === 'string' || typeof n.id === 'number'))
    .map((n) => ({ ...n, id: String(n.id), label: typeof n.label === 'string' && n.label.trim() ? n.label : typeof n.name === 'string' && n.name.trim() ? n.name : String(n.id) }));
  if (Array.isArray(a.edges)) a.edges = a.edges.map((e) => (e && typeof e === 'object' && e.from == null && e.source != null ? { ...e, from: e.source, to: e.target } : e));
  if (!Array.isArray(a.edges) && Array.isArray(a.links)) a.edges = a.links.map((e) => (e && typeof e === 'object' ? { ...e, from: e.from ?? e.source, to: e.to ?? e.target } : e));
  const ids = new Set(a.nodes.map((n) => n.id));
  a.edges = (Array.isArray(a.edges) ? a.edges : []).filter((e) => e && typeof e === 'object' && ids.has(String(e.from)) && ids.has(String(e.to)))
    .map((e) => ({ ...e, from: String(e.from), to: String(e.to) }));
  for (const k of ['groups', 'keywords', 'avoid', 'gaps', 'changes', 'gotchas', 'untapped', 'suggestions', 'next', 'questions', 'readings']) if (k in a && !Array.isArray(a[k])) delete a[k];
  for (const k of ['groups', 'gaps', 'gotchas', 'untapped', 'suggestions', 'keywords']) if (a[k]) a[k] = a[k].filter((x) => x && (typeof x === 'object' || typeof x === 'string'));
  return a;
}

// The analysis on disk, cleaned (it may have been edited by hand or by an agent).
function readAnalysis() { const a = readJson(F.analysis, null); return a && Array.isArray(a.nodes) ? cleanAnalysis(a) : a; }

// Parse a reply into data/analysis.json. Returns an error message, or null when saved.
const MAX_NODES = 250;
function saveAnalysis(text, allText, board, readings, cost, opts = {}) {
  const parsed = extractJson(text) || (allText || []).map(extractJson).filter(Boolean).pop();
  if (parsed && Array.isArray(parsed.nodes)) cleanAnalysis(parsed);
  if (parsed && Array.isArray(parsed.nodes) && parsed.nodes.length > MAX_NODES) return `That reply has ${parsed.nodes.length} cards; Loom draws up to ${MAX_NODES}. Ask for a tighter reading (merge minor supports into their skill's card).`;
  if (opts.check && parsed && Array.isArray(parsed.nodes) && parsed.nodes.length) {
    const old = readAnalysis();
    const lost = [];
    if (old?.nodes?.length && parsed.nodes.length < old.nodes.length * 0.5) lost.push(`${old.nodes.length - parsed.nodes.length} of ${old.nodes.length} cards`);
    for (const k of ['gotchas', 'keywords', 'gaps', 'untapped', 'next']) if (old?.[k]?.length && !parsed[k]?.length) lost.push(`all ${old[k].length} ${k === 'next' ? 'next steps' : k}`);
    if (old?.nodes && JSON.stringify(parsed.nodes) === JSON.stringify(old.nodes) && JSON.stringify(parsed.gotchas || []) === JSON.stringify(old.gotchas || [])) return { confirm: 'This reply is the same reading you already have.' };
    if (lost.length) return { confirm: `This reply would drop ${lost.join(', ')}.` };
  }
  if (!parsed || !Array.isArray(parsed.nodes) || !parsed.nodes.length) {
    const raw = path.join(variantDir(activeVariant()), 'analysis.raw.txt'); // beside the analysis it was meant to replace
    fs.writeFileSync(raw, text || '', 'utf8');
    return `The analysis came back in a shape I could not read, so the chart is unchanged. The raw reply is saved in ${(path.relative(ROOT, raw).startsWith('..') ? raw : path.relative(ROOT, raw)).split(path.sep).join('/')}. Try Analyse again; in copy-and-paste mode, paste only the reply's JSON.`;
  }
  // remember what each image says, so the next pass is faster
  const byId = new Map(board.cards.map((c) => [c.id, c]));
  for (const rd of parsed.readings || []) {
    const card = byId.get(rd.card);
    if (card?.src) readings[path.basename(card.src)] = { name: rd.name, type: rd.type, text: rd.text };
  }
  writeJson(F.readings, readings);
  const guarded = guardSuggestions(readAnalysis(), parsed); // picks wait for the player's Add
  if (opts.notes) opts.notes.push(...guarded);
  parsed.at = Date.now();
  if (cost) parsed.cost = cost;
  if (fs.existsSync(F.analysis)) fs.copyFileSync(F.analysis, F.analysis.replace(/analysis\.json$/, 'analysis.prev.json'));
  writeJson(F.analysis, parsed);
  return null;
}

function treeSummariesFor(board) {
  const out = [];
  for (const [id, alloc] of Object.entries(board.trees || {})) {
    if (!alloc?.allocated?.length) continue;
    const tree = readJson(path.join(TREES, `${slug(id)}.json`), null);
    if (tree) out.push(summariseAllocation(tree, alloc));
  }
  return out;
}

// Codex cards whose names appear in the given text: reference data for copy-and-paste prompts.
function codexFor(text) {
  const entries = Object.values(readJson(F.codex, { entries: {} }).entries || {});
  return entries.filter((e) => text.includes(e.name)).map((e) => {
    const era = e.eras.one ? 'one' : 'pre', c = e.eras[era];
    const lines = c.lines.filter((l) => l.t).map((l) => l.t.replace(/\{\{|\}\}/g, ''));
    return `### ${e.name} (${e.kind}, ${era === 'one' ? '1.0' : 'pre-1.0'} ${c.version}, ${e.url})\n${lines.join('\n')}`;
  });
}

// The full prompt and the images for copy-and-paste mode.
function pastePrompt(kind, message) {
  const board = readJson(F.board, DEFAULT_BOARD);
  const readings = readJson(F.readings, {});
  const chat = readJson(F.chat, { messages: [] });
  const analysis = readAnalysis();
  const images = board.cards.filter((c) => c.type === 'image' && c.src).map((c) => ({ card: c.id, src: c.src, label: c.label || readings[path.basename(c.src)]?.name || '', file: path.basename(c.src) }));
  const known = JSON.stringify([board.cards.map((c) => `${c.label || ''} ${c.text || ''}`), readings, analysis?.nodes?.map((n) => n.label), message || '', chatTail(chat)]);
  const reference = codexFor(known);
  const prompt = kind === 'analyse'
    ? analysisPrompt({ board, readings, imagesDir: IMAGES, treeSummaries: treeSummariesFor(board), chatTail: chatTail(chat), agent: 'paste', reference, lessons: readLessons() })
    : pasteChatPrompt({ message, board, readings, analysis, chatTail: chatTail(chat), reference, lessons: readLessons() });
  return { prompt, images };
}

async function doAnalyse() {
  const kind = 'analyse';
  runEvent(kind, { type: 'start' });
  try {
    const board = readJson(F.board, DEFAULT_BOARD);
    const readings = readJson(F.readings, {});
    const treeSummaries = treeSummariesFor(board);
    const agent = run.agent;
    const prompt = analysisPrompt({ board, readings, imagesDir: IMAGES, treeSummaries, chatTail: chatTail(readJson(F.chat, { messages: [] })), agent, lessons: readLessons() });
    const before = agent === 'codex' ? appFingerprint() : null;
    const r = await agentRun({ kind, agent, prompt, tools: ANALYSE_TOOLS, images: agent === 'codex' ? boardImages(board, readings) : [] });
    if (before && before !== appFingerprint()) runEvent(kind, { type: 'text', text: 'Warning: app files changed during this Analyse run. Check git status before trusting them.' });
    if (run?.stopped) return runEvent(kind, { type: 'error', text: 'Stopped.' });
    if (r.isError) return runEvent(kind, { type: 'error', text: r.text || `${AGENTS[agent].label} returned an error.` });
    const notes = [];
    const err = saveAnalysis(r.text, r.allText, board, readings, r.cost, { notes });
    if (!err && notes.length) runEvent(kind, { type: 'text', text: notes.join(' ') });
    runEvent(kind, err ? { type: 'error', text: err } : { type: 'done' });
  } catch (e) {
    runEvent(kind, { type: 'error', text: e.message });
  } finally { run = null; }
}

// A reply that ends with a loom-change block keeps the proposal beside its text, with what Apply would do.
function withProposal(msg) {
  const { text, proposal, error } = parseProposal(msg.text);
  if (!proposal && !error) return msg;
  msg.text = text + (error ? `\n\n*${error}*` : '');
  if (proposal) {
    msg.proposal = proposal;
    msg.proposalState = 'pending';
    try { msg.proposalLines = applyProposal(readAnalysis(), readJson(F.board, DEFAULT_BOARD), proposal).lines; } catch (e) { msg.proposalLines = [`Loom could not read this change: ${e.message}`]; }
  }
  return msg;
}

// The resolve request for loose end <kind, index> of the current reading.
function resolveRequest(b, paste) {
  const kind = String(b.kind || '');
  if (!KINDS[kind]) throw new BadRequest('Unknown kind of loose end.');
  const analysis = readAnalysis();
  const item = itemOf(analysis, kind, Number(b.index));
  const note = String(b.note || '').trim().slice(0, 4000);
  return { kind, title: String(item.title || ''), display: resolveDisplay(kind, item, note), prompt: resolvePrompt({ kind, item, note, analysis, paste }) };
}

const aboutTag = (a) => ({ id: a.id, label: a.label, type: a.type });

const RESOLUTION_PREV = () => F.analysis.replace(/analysis\.json$/, 'resolution.prev.json');
const SUGGESTION_PREV = () => F.analysis.replace(/analysis\.json$/, 'suggestion.prev.json');

// opts.about: the Flow card or Gear item the message was written under (aboutCard): the agent is told which, the thread tags it.
// opts.resolve: { kind, index, title, prompt } for a resolve request: the thread shows the short message, the agent
// gets the full prompt and no Edit or Write, and the reply's proposed change waits for the player.
async function doChat(message, opts = {}) {
  const kind = 'chat';
  const chat = readJson(F.chat, { sessionId: null, messages: [] });
  const rs = opts.resolve, about = opts.about;
  chat.messages.push({ role: 'user', text: message, ts: Date.now(), ...(rs ? { resolve: { kind: rs.kind, title: rs.title } } : {}), ...(about ? { about: aboutTag(about) } : {}) });
  writeJson(F.chat, chat);
  runEvent(kind, { type: 'start', text: message });
  try {
    const variant = activeVariant();
    // Guild lessons go with a session's first message, every resolve request, and the first message after a new round
    const store = readLessons();
    const sendLessons = !!(store?.lessons?.length || store?.takeaways?.length) && (!chat.sessionId || !!rs || chat.lessonsAt !== store.updatedAt);
    if (sendLessons) { chat.lessonsAt = store.updatedAt; writeJson(F.chat, chat); }
    const prompt = chatPrompt({ lessons: sendLessons ? store : null, message: rs ? rs.prompt : about ? `${about.text}\n\n${message}` : message, board: readJson(F.board, DEFAULT_BOARD), analysis: readAnalysis(), trees: listTrees(), dataDir: path.relative(ROOT, variantDir(variant)) || 'data', variant, sharedDir: path.relative(ROOT, DATA) || 'data' });
    const agent = run.agent;
    const tools = rs ? RESOLVE_TOOLS : CHAT_TOOLS;
    // Codex has no tool allowlist: note the build's files, so a resolve run that edits them anyway is caught
    const buildPrint = () => [F.analysis, F.board].map((f) => { try { return sha(fs.readFileSync(f, 'utf8')); } catch { return ''; } }).join();
    const before = rs ? buildPrint() : null;
    const earlier = chat.messages.length > 1 ? `Earlier in this conversation:\n${chatTail({ messages: chat.messages.slice(0, -1) })}\n\n` : '';
    // a saved session belongs to the agent that made it; switching agents starts fresh with the recent thread
    const resume = chat.sessionAgent === agent || (!chat.sessionAgent && agent === 'claude') ? chat.sessionId : null;
    let r = await agentRun({ kind, agent, prompt: resume ? prompt : earlier + prompt, tools, resume });
    if (r.isError && resume && !run?.stopped && !r.allText?.length) {
      // the saved session is gone: start a fresh one, carrying the recent thread
      chat.sessionId = null;
      r = await agentRun({ kind, agent, prompt: earlier + prompt, tools });
    }
    const stopped = !!run?.stopped;
    const reply = withProposal({
      role: 'assistant', ts: Date.now(), tools: r.toolNotes || [], error: r.isError && !stopped,
      text: (r.allText?.length ? r.allText.join('\n\n') : r.text) || (stopped ? '(stopped)' : '(no reply)'),
    });
    if (before && before !== buildPrint()) reply.text += '\n\n**Warning:** the build files changed during this run, before you chose to apply anything. Undo the reading if that was not wanted.';
    chat.messages.push(reply);
    if (r.sessionId && !r.isError) { chat.sessionId = r.sessionId; chat.sessionAgent = agent; }
    const last = chat.messages[chat.messages.length - 1]; last.agent = agent;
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

const isOurs = (host) => host === `localhost:${PORT}` || host === `127.0.0.1:${PORT}`;

// ---------- the Guild library (public/guild.html): every round's builds, what the critics said, and its report ----------
const GUILD = path.join(DATA, 'guild');
function guildLibrary() {
  const roundsDir = path.join(GUILD, 'rounds');
  const people = Object.fromEntries((readJson(path.join(GUILD, 'personas.json'), { personas: [] }).personas || []).map((p) => [p.id, p]));
  const dirs = fs.existsSync(roundsDir) ? fs.readdirSync(roundsDir).filter((d) => /^\d{3}$/.test(d)).sort().reverse() : [];
  return { rounds: dirs.map((d) => {
    const dir = path.join(roundsDir, d), files = fs.readdirSync(dir), n = Number(d);
    const meta = readJson(path.join(dir, 'round.json'), {}), learned = readJson(path.join(dir, 'learn.json'), null);
    const critiques = files.filter((f) => /^critique-.+\.json$/.test(f)).map((f) => readJson(path.join(dir, f), null)).filter((c) => c?.reviews);
    const builds = files.filter((f) => /^build-.+\.json$/.test(f)).map((f) => readJson(path.join(dir, f), null)).filter((b) => b?.build).map((b) => {
      const reviews = critiques.flatMap((c) => c.reviews.filter((r) => r.build === b.id).map((r) => ({ critic: c.personaName, kind: c.kind, overall: r.overall, scores: r.scores || {}, plaudits: r.plaudits || [], criticisms: r.criticisms || [], suggestions: r.suggestions || [], wrong: (r.factcheck || []).filter((x) => x.verdict === 'wrong'), comment: r.comment || '' })));
      const sc = reviews.map((r) => r.overall).filter(Number.isFinite);
      const vid = `guild-r${n}-${b.persona}`;
      return { id: b.id, round: n, persona: b.persona, personaName: b.personaName, kind: b.kind, group: people[b.persona]?.group || '', revisedFrom: b.revisedFrom || null,
        score: sc.length ? Math.round((sc.reduce((a, c) => a + c, 0) / sc.length) * 10) / 10 : null, build: b.build, reviews,
        variant: fs.existsSync(path.join(VARIANTS, vid, 'board.json')) ? vid : null };
    }).sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
    return { n, theme: meta.theme || '', seed: meta.seed || null, revise: !!meta.revise, startedAt: meta.startedAt || null, summary: learned?.summary || '', takeaways: learned?.playerTakeaways || [],
      report: fs.existsSync(path.join(dir, 'site', 'index.html')) ? `/guild-report/${d}/index.html` : null, builds };
  }) };
}

async function route(req, res) {
  const url = new URL(req.url, `http://${req.headers.host}`);
  let p;
  try { p = decodeURIComponent(url.pathname); } catch { return send(res, 400, { error: 'Malformed address.' }); }
  const m = req.method;

  // Only this machine's own page may talk to the server (it can run Claude Code).
  if (!isOurs(req.headers.host)) return send(res, 403, { error: 'Forbidden host' });
  const origin = req.headers.origin;
  if (origin && !isOurs(origin.replace(/^http:\/\//, ''))) return send(res, 403, { error: 'Forbidden origin' });
  if (m !== 'GET' && !origin && req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin') return send(res, 403, { error: 'Forbidden' });

  if (p === '/api/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
    res.write(`data: ${JSON.stringify({ type: 'hello', boot: BOOT })}\n\n`);
    clients.add(res);
    everSeen = true; clearTimeout(idleTimer);
    req.on('close', () => { clients.delete(res); idleCheck(); });
    return;
  }
  if (p === '/api/status') return send(res, 200, { boot: BOOT, agent: agentStatus(), variants: listVariants(), run: run ? { kind: run.kind, log: run.log, startedAt: run.startedAt } : null });

  if (p === '/api/variants' && m === 'GET') return send(res, 200, listVariants());
  if (p === '/api/variants' && m === 'POST') {
    if (run) return send(res, 409, { error: `Busy (${run.kind}).` });
    const b = await jsonBody(req);
    const name = String(b.name || '').trim();
    if (!name) return send(res, 400, { error: 'Name the variant first.' });
    if (b.from && b.from !== 'main' && !(VARIANT_ID.test(String(b.from)) && fs.existsSync(path.join(VARIANTS, String(b.from), 'board.json')))) return send(res, 404, { error: 'No such variant to branch from.' });
    const from = b.from && b.from !== 'main' && VARIANT_ID.test(String(b.from)) && fs.existsSync(path.join(VARIANTS, String(b.from), 'board.json')) ? String(b.from) : (b.from ? 'main' : activeVariant());
    setVariant(branchVariant(name, from));
    return send(res, 200, listVariants());
  }
  if (p === '/api/variants/switch' && m === 'POST') {
    if (run) return send(res, 409, { error: `Busy (${run.kind}).` });
    const { id } = await jsonBody(req);
    if (id !== 'main' && (!VARIANT_ID.test(String(id)) || !fs.existsSync(path.join(VARIANTS, String(id), 'board.json')))) return send(res, 404, { error: 'No such variant' });
    setVariant(String(id));
    return send(res, 200, listVariants());
  }
  const vm = p.match(/^\/api\/variants\/([a-z0-9-]+)$/);
  if (vm && m === 'DELETE') {
    if (vm[1] === 'main') return send(res, 400, { error: 'The main build cannot be deleted.' });
    if (run) return send(res, 409, { error: `Busy (${run.kind}).` });
    if (activeVariant() === vm[1]) setVariant('main');
    fs.rmSync(path.join(VARIANTS, vm[1]), { recursive: true, force: true });
    broadcast({ type: 'variant', active: activeVariant() });
    return send(res, 200, listVariants());
  }

  if (p === '/api/board' && m === 'GET') return send(res, 200, { ...DEFAULT_BOARD, ...readJson(F.board, {}) });
  if (p === '/api/board' && m === 'PUT') {
    const { board, clientId, variant } = await jsonBody(req);
    if (!board || !Array.isArray(board.cards)) return send(res, 400, { error: 'Bad board' });
    if (variant && variant !== activeVariant()) return send(res, 409, { error: `That edit was for the variant "${variant}", which is no longer the one open. Reload to carry on.` });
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

  if (p === '/api/analysis/undo' && m === 'POST') {
    const prev = F.analysis.replace(/analysis\.json$/, 'analysis.prev.json');
    if (!fs.existsSync(prev)) return send(res, 404, { error: 'There is no earlier reading to go back to.' });
    const now = fs.existsSync(F.analysis) ? fs.readFileSync(F.analysis) : null;
    fs.copyFileSync(prev, F.analysis);
    if (now) fs.writeFileSync(prev, now);
    return send(res, 200, { ok: true });
  }
  if (p === '/api/analysis' && m === 'GET') return send(res, 200, { analysis: readAnalysis(), readings: readJson(F.readings, {}) });
  if (p === '/api/connect' && m === 'GET') return send(res, 200, await connectStatus(url.searchParams.has('fresh')));
  if (p === '/api/connect/sign-in' && m === 'POST') {
    const b = await jsonBody(req);
    if (b.agent !== 'claude' && b.agent !== 'codex') return send(res, 400, { error: 'Unknown agent' });
    signInAt = 0; // check again on the next look
    return send(res, 200, openSignIn(b.agent));
  }
  if (p === '/api/connect' && m === 'POST') {
    // the player picks how Loom thinks: a signed-in CLI, or copy-and-paste
    const b = await jsonBody(req);
    if (!['claude', 'codex', 'paste'].includes(b.agent)) return send(res, 400, { error: 'Unknown agent' });
    const st = await connectStatus(true);
    if (b.agent !== 'paste' && !st[b.agent].signedIn) return send(res, 409, { error: `${AGENTS[b.agent].label} is not signed in yet.` });
    writeJson(F.settings, { ...settings(), agent: b.agent, connected: b.agent });
    broadcast({ type: 'settings' });
    return send(res, 200, { ...(await connectStatus()), status: agentStatus() });
  }
  if (p === '/api/settings' && m === 'PUT') {
    const b = await jsonBody(req);
    if (!['auto', 'claude', 'codex', 'paste'].includes(b.agent)) return send(res, 400, { error: 'Unknown agent' });
    // choosing copy-and-paste from Counsel's picker is choosing it as the way in, too
    writeJson(F.settings, { ...settings(), agent: b.agent, ...(b.agent === 'paste' ? { connected: 'paste' } : {}) });
    broadcast({ type: 'settings' });
    return send(res, 200, agentStatus());
  }
  if (p === '/api/paste/prompt' && m === 'POST') {
    const b = await jsonBody(req);
    if (b.resolve) { let rq; try { rq = resolveRequest(b.resolve, true); } catch (e) { return send(res, 400, { error: e.message }); } return send(res, 200, { ...pastePrompt('chat', rq.prompt), display: rq.display }); }
    if (b.kind !== 'analyse' && !String(b.message || '').trim()) return send(res, 400, { error: 'Empty message' });
    const about = b.kind !== 'analyse' ? aboutCard(readAnalysis(), readJson(F.board, DEFAULT_BOARD), b.about) : null;
    return send(res, 200, pastePrompt(b.kind === 'analyse' ? 'analyse' : 'chat', (about ? `${about.text}\n\n` : '') + String(b.message || '').trim()));
  }
  if (p === '/api/paste/reply' && m === 'POST') {
    const b = await jsonBody(req);
    const reply = String(b.reply || '').trim();
    if (!reply) return send(res, 400, { error: 'Paste the reply first.' });
    if (b.kind === 'analyse') {
      if (reply.length > 1_500_000) return send(res, 413, { error: 'That reply is too big to be a reading (over 1.5 MB).' });
      const err = saveAnalysis(reply, [reply], readJson(F.board, DEFAULT_BOARD), readJson(F.readings, {}), null, { check: !b.force });
      if (err?.confirm) return send(res, 409, { error: err.confirm, confirm: true });
      return err ? send(res, 422, { error: err }) : send(res, 200, { ok: true, undo: true });
    }
    let rq = null;
    if (b.resolve) { try { rq = resolveRequest(b.resolve, true); } catch (e) { return send(res, 400, { error: e.message }); } }
    const message = rq ? rq.display : String(b.message || '').trim();
    if (!message) return send(res, 400, { error: 'Empty message' });
    const chat = readJson(F.chat, { sessionId: null, messages: [] });
    const about = rq ? null : aboutCard(readAnalysis(), readJson(F.board, DEFAULT_BOARD), b.about);
    chat.messages.push({ role: 'user', text: message, ts: Date.now(), ...(rq ? { resolve: { kind: rq.kind, title: rq.title } } : {}), ...(about ? { about: aboutTag(about) } : {}) }, withProposal({ role: 'assistant', text: reply, ts: Date.now(), tools: [], agent: 'paste' }));
    writeJson(F.chat, chat);
    return send(res, 200, { ok: true });
  }
  if (p === '/api/analyse' && m === 'POST') {
    if (run) return send(res, 409, { error: `Busy (${run.kind}).` });
    const agent = currentAgent();
    if (agent === 'paste') return send(res, 409, { error: 'Copy-and-paste mode: use the Analyse dialog.', paste: true });
    run = { kind: 'analyse', agent, log: [], startedAt: Date.now() };
    doAnalyse();
    return send(res, 202, { ok: true });
  }
  if (p === '/api/chat' && m === 'GET') return send(res, 200, { messages: readJson(F.chat, { messages: [] }).messages });
  if (p === '/api/chat' && m === 'POST') {
    const body = await jsonBody(req);
    const message = typeof body.message === 'string' ? body.message : '';
    if (!message.trim()) return send(res, 400, { error: 'Empty message' });
    if (run) return send(res, 409, { error: `Busy (${run.kind}).` });
    const agent = currentAgent();
    if (agent === 'paste') return send(res, 409, { error: 'Copy-and-paste mode: use the chat dialog.', paste: true });
    const about = aboutCard(readAnalysis(), readJson(F.board, DEFAULT_BOARD), body.about);
    run = { kind: 'chat', agent, log: [], startedAt: Date.now() };
    doChat(message.trim(), { about });
    return send(res, 202, { ok: true, ...(about ? { about: aboutTag(about) } : {}) });
  }
  if (p === '/api/resolve' && m === 'POST') {
    const b = await jsonBody(req);
    if (run) return send(res, 409, { error: `Busy (${run.kind}).` });
    const agent = currentAgent();
    if (agent === 'paste') return send(res, 409, { error: 'Copy-and-paste mode: use the chat dialog.', paste: true });
    let rq; try { rq = resolveRequest(b, false); } catch (e) { return send(res, 400, { error: e.message }); }
    run = { kind: 'chat', agent, log: [], startedAt: Date.now() };
    doChat(rq.display, { resolve: rq });
    return send(res, 202, { ok: true, display: rq.display });
  }
  // a proposed change from Counsel: apply it, set it aside, or take the last applied one back
  if (p === '/api/proposal/apply' && m === 'POST') {
    const b = await jsonBody(req);
    if (run?.kind === 'analyse') return send(res, 409, { error: 'Wait for the analysis to finish.' });
    const chat = readJson(F.chat, { messages: [] });
    const msg = chat.messages[Number(b.index)];
    if (!msg?.proposal) return send(res, 404, { error: 'That message has no proposed change.' });
    if (msg.proposalState === 'applied') return send(res, 409, { error: 'Already applied.' });
    const analysis = readAnalysis(), board = readJson(F.board, DEFAULT_BOARD);
    if (!analysis) return send(res, 409, { error: 'There is no reading to change yet.' });
    const out = applyProposal(analysis, board, msg.proposal);
    writeJson(RESOLUTION_PREV(), { analysis, board, index: Number(b.index) });
    out.analysis.at = analysis.at;
    writeJson(F.analysis, out.analysis);
    if (JSON.stringify(out.board.gear || []) !== JSON.stringify(board.gear || [])) { const text = writeJson(F.board, out.board); lastBoardHash = sha(text); broadcast({ type: 'board' }); }
    msg.proposalState = 'applied'; msg.proposalLines = out.lines; msg.appliedAt = Date.now();
    writeJson(F.chat, chat);
    return send(res, 200, { ok: true, lines: out.lines });
  }
  if (p === '/api/proposal/dismiss' && m === 'POST') {
    const b = await jsonBody(req);
    const chat = readJson(F.chat, { messages: [] });
    const msg = chat.messages[Number(b.index)];
    if (!msg?.proposal || msg.proposalState === 'applied') return send(res, 409, { error: 'Nothing to set aside.' });
    msg.proposalState = b.undo ? 'pending' : 'dismissed';
    writeJson(F.chat, chat);
    return send(res, 200, { ok: true });
  }
  if (p === '/api/proposal/undo' && m === 'POST') {
    const prev = readJson(RESOLUTION_PREV(), null);
    if (!prev?.analysis) return send(res, 404, { error: 'There is no applied change to take back.' });
    writeJson(F.analysis, prev.analysis);
    const board = readJson(F.board, DEFAULT_BOARD);
    if (JSON.stringify(prev.board?.gear || []) !== JSON.stringify(board.gear || [])) { const text = writeJson(F.board, { ...board, gear: prev.board.gear }); lastBoardHash = sha(text); broadcast({ type: 'board' }); }
    const chat = readJson(F.chat, { messages: [] });
    const msg = chat.messages[prev.index];
    if (msg?.proposal) { msg.proposalState = 'pending'; delete msg.appliedAt; writeJson(F.chat, chat); }
    fs.unlinkSync(RESOLUTION_PREV());
    return send(res, 200, { ok: true });
  }
  // a suggestion from the reading: add it to the build, set it aside (Not now) or bring it back, or take the last added one back
  if (p === '/api/suggestion' && m === 'POST') {
    const b = await jsonBody(req);
    if (run?.kind === 'analyse') return send(res, 409, { error: 'Wait for the analysis to finish.' });
    const analysis = readAnalysis(), board = readJson(F.board, DEFAULT_BOARD);
    const i = Number(b.index), x = analysis?.suggestions?.[i];
    if (!x || String(x.title || '') !== String(b.title || '')) return send(res, 409, { error: 'That suggestion has changed. Look again.' });
    if (b.action === 'decline' || b.action === 'reopen') {
      if (x.status === 'added') return send(res, 409, { error: 'It is already added: use Undo.' });
      x.status = b.action === 'decline' ? 'declined' : 'open';
      writeJson(F.analysis, analysis);
      return send(res, 200, { ok: true });
    }
    if (b.action !== 'add') return send(res, 400, { error: 'Unknown action.' });
    if (x.status === 'added') return send(res, 409, { error: 'Already added.' });
    let out; try { out = applySuggestion(analysis, board, i); } catch (e) { return send(res, 400, { error: e.message }); }
    writeJson(SUGGESTION_PREV(), { analysis, board, title: x.title });
    writeJson(F.analysis, out.analysis);
    if (JSON.stringify(out.board.gear || []) !== JSON.stringify(board.gear || [])) { const text = writeJson(F.board, out.board); lastBoardHash = sha(text); broadcast({ type: 'board' }); }
    return send(res, 200, { ok: true, lines: out.lines });
  }
  if (p === '/api/suggestion/undo' && m === 'POST') {
    if (run?.kind === 'analyse') return send(res, 409, { error: 'Wait for the analysis to finish.' });
    const prev = readJson(SUGGESTION_PREV(), null);
    if (!prev?.analysis) return send(res, 404, { error: 'There is no added suggestion to take back.' });
    if (prev.analysis.at !== readAnalysis()?.at) { fs.unlinkSync(SUGGESTION_PREV()); return send(res, 409, { error: 'The build has been analysed again since, so Undo would lose that reading.' }); }
    writeJson(F.analysis, prev.analysis);
    const board = readJson(F.board, DEFAULT_BOARD);
    if (JSON.stringify(prev.board?.gear || []) !== JSON.stringify(board.gear || [])) { const text = writeJson(F.board, { ...board, gear: prev.board.gear }); lastBoardHash = sha(text); broadcast({ type: 'board' }); }
    fs.unlinkSync(SUGGESTION_PREV());
    return send(res, 200, { ok: true, title: prev.title });
  }
  if (p === '/api/chat/reset' && m === 'POST') {
    if (run?.kind === 'chat') return send(res, 409, { error: 'Wait for the reply, or stop it first.' });
    writeJson(F.chat, { sessionId: null, messages: [] });
    return send(res, 200, { ok: true });
  }
  if (p === '/api/stop' && m === 'POST') {
    if (run?.child) { run.stopped = true; stopChild(run.child); }
    return send(res, 200, { ok: true });
  }

  if (p === '/api/guild' && m === 'GET') return send(res, 200, guildLibrary());
  if (p === '/api/guild/promote' && m === 'POST') {
    const { round, persona } = await jsonBody(req);
    try { const id = promoteBuild({ dataDir: DATA, round, persona }); return send(res, 200, { id, variants: listVariants() }); }
    catch (e) { return send(res, 400, { error: e.message }); }
  }
  const gr = p.match(/^\/guild-report\/(\d{3})\/(.+)$/);
  if (gr && m === 'GET') return serveFile(res, path.join(GUILD, 'rounds', gr[1], 'site'), decodeURIComponent(gr[2]));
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
  route(req, res).catch((e) => { if (!res.headersSent) send(res, e instanceof BadRequest ? 400 : 500, { error: e.message }); else res.end(); });
});
// Open Loom. In app mode, in a window of its own (Edge or Chrome's app mode) when one is installed.
function openBrowser(url) {
  if (process.env.LOOM_NO_OPEN) return;
  const go = (cmd, args) => spawn(cmd, args, { detached: true, stdio: 'ignore' }).unref();
  if (APP && process.platform === 'win32') {
    const roots = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean);
    const exe = roots.flatMap((r) => [path.join(r, 'Microsoft', 'Edge', 'Application', 'msedge.exe'), path.join(r, 'Google', 'Chrome', 'Application', 'chrome.exe')]).find((f) => fs.existsSync(f));
    if (exe) return go(exe, [`--app=${url}`, '--window-size=1500,950']);
  }
  if (process.platform === 'win32') go('cmd', ['/c', 'start', '', url]);
  else go(process.platform === 'darwin' ? 'open' : 'xdg-open', [url]);
}

// App mode has no console to close, so the server leaves once the last window has gone.
let idleTimer = null, everSeen = false;
function idleCheck() {
  if (!APP) return;
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    if (clients.size) return;
    if (run) return idleCheck(); // let a running analysis finish and save
    process.exit(0);
  }, everSeen ? 8000 : 90000);
}

// Is the thing holding this port another Loom?
async function loomAt(port) {
  try { const r = await fetch(`http://127.0.0.1:${port}/api/status`, { signal: AbortSignal.timeout(1500) }); return typeof (await r.json()).boot === 'string'; } catch { return false; }
}
const FIRST_PORT = PORT;
server.on('error', async (e) => {
  if (e.code === 'EADDRINUSE') {
    const url = `http://localhost:${PORT}`;
    if (await loomAt(PORT)) { // already running: that is fine, just show it
      console.log(`Loom is already running at ${url}. Opening it.`);
      openBrowser(url);
      setTimeout(() => process.exit(0), 300);
      return;
    }
    if (PORT < FIRST_PORT + 9) { PORT += 1; server.listen(PORT, '127.0.0.1'); return; } // something else has it: try the next one
  }
  console.error(e.message);
  process.exit(1);
});
server.on('listening', () => {
  const url = `http://localhost:${PORT}`;
  console.log(`Loom is up: ${url}
  data:   ${DATA}
  agent:  ${AGENTS[currentAgent()].label} (setting: ${settings().agent}; claude ${available().claude ? 'found' : 'not found'}, codex ${available().codex ? 'found' : 'not found'})`);
  if (APP || process.argv.includes('--open')) openBrowser(url);
  idleCheck();
});
server.listen(PORT, '127.0.0.1');
