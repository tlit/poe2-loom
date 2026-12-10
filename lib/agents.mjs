// Who does the thinking for Analyse and Counsel.
//   claude  Claude Code CLI, headless (claude -p). Needs a Claude Pro/Max plan or an API key.
//   codex   OpenAI Codex CLI, headless (codex exec). Needs a paid ChatGPT plan or an OpenAI API key.
//   paste   No CLI: Loom builds the prompt, the player pastes it into any chat site and pastes the reply back.
// Both CLIs are driven the same way: prompt on stdin, JSON events on stdout, normalised here to
// { type: 'text' | 'tool', text } for the page.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

export const AGENTS = {
  claude: { label: 'Claude Code', plan: 'Claude Pro or Max, or an Anthropic API key' },
  codex: { label: 'Codex (ChatGPT)', plan: 'a paid ChatGPT plan, or an OpenAI API key' },
  paste: { label: 'Copy and paste', plan: 'any chat site, free plans included' },
};

// ---------- finding the CLIs ----------
const found = new Map();
function findBin(base, envVar, extraDirs = []) {
  if (found.has(base)) return found.get(base);
  const names = process.platform === 'win32' ? [`${base}.exe`, `${base}.cmd`] : [base];
  const cands = [];
  if (process.env[envVar]) cands.push(process.env[envVar]);
  for (const dir of (process.env.PATH || '').split(path.delimiter)) if (dir) for (const n of names) cands.push(path.join(dir, n));
  for (const dir of extraDirs) for (const n of names) cands.push(path.join(dir, n));
  const bin = cands.find((c) => { try { return fs.statSync(c).isFile(); } catch { return false; } }) || null;
  found.set(base, bin);
  return bin;
}

export function findClaude() {
  const extra = [path.join(os.homedir(), '.local', 'bin')];
  try {
    const ext = path.join(os.homedir(), '.vscode', 'extensions');
    for (const d of fs.readdirSync(ext).filter((x) => x.startsWith('anthropic.claude-code')).sort().reverse()) extra.push(path.join(ext, d, 'resources', 'native-binary'));
  } catch { /* no VS Code */ }
  return findBin('claude', 'CLAUDE_BIN', extra);
}

export function findCodex() {
  const extra = [path.join(os.homedir(), '.local', 'bin')];
  if (process.env.APPDATA) extra.push(path.join(process.env.APPDATA, 'npm')); // npm i -g @openai/codex
  if (process.platform !== 'win32') extra.push('/usr/local/bin', '/opt/homebrew/bin');
  return findBin('codex', 'CODEX_BIN', extra);
}

export const available = () => ({ claude: findClaude(), codex: findCodex() });

// 'auto' picks the first CLI that is installed, else copy-paste.
export function resolveAgent(choice) {
  const have = available();
  if (choice === 'claude' || choice === 'codex') return have[choice] ? choice : 'paste';
  if (choice === 'paste') return 'paste';
  return have.claude ? 'claude' : have.codex ? 'codex' : 'paste';
}

// ---------- running ----------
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

function childEnv() {
  const env = { ...process.env };
  for (const k of ['CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_CODE_SSE_PORT']) delete env[k];
  // The tools the agent runs are "node tools/...": make sure the runtime Loom itself uses is found first.
  const pathKey = Object.keys(env).find((k) => k.toLowerCase() === 'path') || 'PATH';
  env[pathKey] = path.dirname(process.execPath) + path.delimiter + (env[pathKey] || '');
  return env;
}

function start(bin, args, cwd) {
  const shell = /\.(cmd|bat)$/i.test(bin);
  const q = (a) => (shell && /[\s()*&|<>^"',]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a);
  return spawn(shell ? `"${bin}"` : bin, args.map(q), { cwd, env: childEnv(), windowsHide: true, shell });
}

// ---------- signing in ----------
// Whether each CLI is installed and signed in. An API key in the environment counts as signed in.
//   claude: `claude auth status` prints JSON with loggedIn.  codex: `codex login status` exits 0 when signed in.
function probe(bin, args, ms = 20000) {
  return new Promise((resolve) => {
    let out = '', done = false;
    const child = start(bin, args, os.homedir());
    const finish = (code) => { if (done) return; done = true; clearTimeout(t); resolve({ code, out }); };
    const t = setTimeout(() => { stopChild(child); finish(-1); }, ms);
    child.stdout?.on('data', (d) => { out += d; });
    child.stderr?.on('data', (d) => { out += d; });
    child.on('error', () => finish(-1));
    child.on('close', (code) => finish(code));
  });
}
export async function signInStatus() {
  const have = available();
  const claude = { installed: !!have.claude, signedIn: false, how: '' };
  const codex = { installed: !!have.codex, signedIn: false, how: '' };
  const [c, x] = await Promise.all([
    have.claude ? probe(have.claude, ['auth', 'status']) : null,
    have.codex ? probe(have.codex, ['login', 'status']) : null,
  ]);
  if (c) { try { const j = JSON.parse(c.out.slice(c.out.indexOf('{'))); claude.signedIn = !!j.loggedIn; claude.how = j.authMethod || ''; } catch { claude.signedIn = c.code === 0 && /logged in/i.test(c.out) && !/not logged in/i.test(c.out); } }
  if (x) { codex.signedIn = x.code === 0; codex.how = x.out.trim().split('\n')[0].slice(0, 80); }
  if (process.env.ANTHROPIC_API_KEY && claude.installed && !claude.signedIn) { claude.signedIn = true; claude.how = 'API key'; }
  if (process.env.OPENAI_API_KEY && codex.installed && !codex.signedIn) { codex.signedIn = true; codex.how = 'API key'; }
  return { claude, codex };
}

// The command that signs a CLI in, and a terminal window running it (the sign-in opens the browser from there).
export const LOGIN = { claude: ['auth', 'login'], codex: ['login'] };
export function openSignIn(agent) {
  const bin = agent === 'claude' ? findClaude() : agent === 'codex' ? findCodex() : null;
  if (!bin) return { ok: false, error: `${AGENTS[agent]?.label || agent} is not installed.` };
  const cmd = [bin, ...LOGIN[agent]];
  try {
    if (process.platform === 'win32') {
      spawn('cmd.exe', ['/c', 'start', '"Sign in"', 'cmd.exe', '/k', ...cmd.map((a) => (/\s/.test(a) ? `"${a}"` : a))], { detached: true, stdio: 'ignore', windowsHide: false, shell: false, windowsVerbatimArguments: true }).unref();
    } else if (process.platform === 'darwin') {
      const line = cmd.map((a) => `'${a.replace(/'/g, `'\\''`)}'`).join(' ');
      spawn('osascript', ['-e', `tell application "Terminal" to do script "${line.replace(/"/g, '\\"')}"`, '-e', 'tell application "Terminal" to activate'], { detached: true, stdio: 'ignore' }).unref();
    } else {
      spawn('x-terminal-emulator', ['-e', ...cmd], { detached: true, stdio: 'ignore' }).unref();
    }
    return { ok: true, command: `${path.basename(bin).replace(/\.(exe|cmd)$/i, '')} ${LOGIN[agent].join(' ')}` };
  } catch (e) {
    return { ok: false, error: e.message, command: `${path.basename(bin).replace(/\.(exe|cmd)$/i, '')} ${LOGIN[agent].join(' ')}` };
  }
}

// A .cmd launcher sits between us and the real process, so stop the whole tree.
export function stopChild(child) {
  if (!child || child.exitCode !== null) return;
  if (process.platform === 'win32' && child.pid) spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
  else child.kill();
}

function pump(child, onLine) {
  let buf = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line) continue;
      let ev; try { ev = JSON.parse(line); } catch { continue; } // not an event line
      onLine(ev);
    }
  });
}

// opts: { cwd, prompt, tools (Claude allowlist), resume, images (absolute paths), onEvent, onChild }
// resolves { text, allText, toolNotes, sessionId, isError, stderr, cost }
export function runAgent(agent, opts) {
  if (agent === 'claude') return runClaude(opts);
  if (agent === 'codex') return runCodex(opts);
  return Promise.resolve({ isError: true, text: 'Copy-and-paste mode has no command-line agent to run.' });
}

function runClaude({ cwd, prompt, tools, resume, onEvent, onChild }) {
  return new Promise((resolve) => {
    const bin = findClaude();
    if (!bin) return resolve({ isError: true, text: 'Claude Code was not found. Install it, or set CLAUDE_BIN to the path of claude.exe, then restart Loom.' });
    const args = ['-p', '--output-format', 'stream-json', '--verbose', '--permission-mode', 'acceptEdits'];
    if (resume) args.push('--resume', resume);
    if (process.env.LOOM_MODEL) args.push('--model', process.env.LOOM_MODEL);
    args.push('--allowedTools', tools.join(','));
    const child = start(bin, args, cwd);
    onChild?.(child);

    let stderr = '', sessionId = null, final = null;
    const texts = [], toolNotes = [];
    pump(child, (ev) => {
      if (ev.session_id) sessionId = ev.session_id;
      if (ev.type === 'assistant') {
        for (const block of ev.message?.content || []) {
          if (block.type === 'text' && block.text?.trim()) { texts.push(block.text); onEvent({ type: 'text', text: block.text }); }
          if (block.type === 'tool_use') { const note = describeTool(block.name, block.input); toolNotes.push(note); onEvent({ type: 'tool', text: note }); }
        }
      } else if (ev.type === 'result') final = ev;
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

// Codex CLI. `codex exec` runs one task non-interactively; --json streams events; -o writes the final
// message to a file. There is no per-tool allowlist as with Claude: it runs in Codex's workspace-write
// sandbox (it can only write inside this folder) with network on, because Loom's lookup tools fetch pages.
// Event names have changed between Codex versions, so both the newer item.* events and the older msg.*
// events are understood. Extra flags can be added with LOOM_CODEX_ARGS (e.g. "--search" for web search,
// if your Codex version supports it in exec mode).
function runCodex({ cwd, prompt, resume, images = [], onEvent, onChild }) {
  return new Promise((resolve) => {
    const bin = findCodex();
    if (!bin) return resolve({ isError: true, text: 'Codex was not found. Install it (npm i -g @openai/codex), sign in with "codex login", or set CODEX_BIN, then restart Loom.' });
    const lastFile = path.join(os.tmpdir(), `loom-codex-${process.pid}-${Date.now()}.txt`);
    const args = ['exec', '--json', '--skip-git-repo-check', '--full-auto', '-c', 'sandbox_workspace_write.network_access=true', '-C', cwd, '-o', lastFile];
    if (process.env.LOOM_CODEX_MODEL) args.push('-m', process.env.LOOM_CODEX_MODEL);
    if (process.env.LOOM_CODEX_ARGS) args.push(...process.env.LOOM_CODEX_ARGS.split(/\s+/).filter(Boolean));
    if (images.length) args.push('-i', images.join(','));
    if (resume) args.push('resume', resume);
    args.push('-'); // the prompt comes on stdin
    const child = start(bin, args, cwd);
    onChild?.(child);

    let stderr = '', sessionId = null, failure = null, lastMessage = null;
    const texts = [], toolNotes = [];
    const tool = (note) => { toolNotes.push(note); onEvent({ type: 'tool', text: note }); };
    const say = (text) => { if (text?.trim()) { texts.push(text); onEvent({ type: 'text', text }); } };
    pump(child, (ev) => {
      sessionId = ev.thread_id || ev.session_id || ev.msg?.session_id || sessionId;
      // newer: { type: 'item.started' | 'item.completed', item: { type, ... } }
      const item = ev.item;
      if (item) {
        const t = item.type || item.item_type;
        if (ev.type === 'item.completed' && (t === 'agent_message' || t === 'assistant_message')) say(item.text);
        else if (ev.type === 'item.started' && t === 'command_execution') tool(describeTool('Bash', { command: item.command }));
        else if (ev.type === 'item.started' && t === 'web_search') tool(describeTool('WebSearch', { query: item.query }));
        else if (ev.type === 'item.completed' && t === 'file_change') tool(`Editing ${(item.changes || []).map((c) => path.basename(String(c.path || ''))).join(', ') || 'files'}`);
        return;
      }
      if (ev.type === 'turn.failed') { failure = ev.error?.message || 'Codex reported a failed turn.'; return; }
      if (ev.type === 'error') { failure = ev.message || ev.error?.message || 'Codex reported an error.'; return; }
      // older: { msg: { type, ... } }
      const m = ev.msg;
      if (!m) return;
      if (m.type === 'agent_message') say(m.message);
      else if (m.type === 'exec_command_begin') tool(describeTool('Bash', { command: [].concat(m.command || []).join(' ') }));
      else if (m.type === 'web_search_begin') tool(describeTool('WebSearch', { query: m.query }));
      else if (m.type === 'patch_apply_begin') tool(`Editing ${Object.keys(m.changes || {}).map((p) => path.basename(p)).join(', ') || 'files'}`);
      else if (m.type === 'task_complete' && m.last_agent_message) lastMessage = m.last_agent_message;
      else if (m.type === 'error' || m.type === 'stream_error') failure = m.message || 'Codex reported an error.';
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (d) => { stderr = (stderr + d).slice(-4000); });
    child.on('error', (e) => resolve({ isError: true, text: `Could not start Codex: ${e.message}` }));
    child.on('close', (code) => {
      let final = null;
      try { final = fs.readFileSync(lastFile, 'utf8').trim() || null; fs.unlinkSync(lastFile); } catch { /* not written */ }
      final = final || lastMessage || texts[texts.length - 1] || '';
      const isError = !!failure || (code !== 0 && !final);
      resolve({ text: isError && !final ? failure || stderr.trim() || `Codex exited with code ${code}.` : final, allText: texts.length ? texts : final ? [final] : [], toolNotes, sessionId, isError, stderr });
    });
    child.stdin.on('error', () => { /* child exited early */ });
    child.stdin.end(prompt, 'utf8');
  });
}
