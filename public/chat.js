// Counsel: the chat. Messages go to the local server, which runs Claude Code or Codex headless inside
// this repo, so it can see the board and edit the app. In copy-and-paste mode the player relays it by hand.
import { state, api, on, h, $, md, toast } from './core.js';
import { openPaste } from './paste.js';

const log = $('#chat-log'), input = $('#chat-input'), form = $('#chat-form');
let history = [];

function bubble(m) {
  const el = h('div', { class: `msg ${m.role}${m.error ? ' error' : ''}` });
  if (m.role === 'assistant' && m.tools?.length) el.append(h('div', { class: 'msg-tools' }, m.tools.slice(-6).map((t) => h('span', {}, t))));
  el.append(h('div', { class: 'msg-body', html: m.role === 'user' ? md(m.text) : md(m.text) }));
  return el;
}

function render() {
  const run = state.run?.kind === 'chat' ? state.run : null;
  const items = history.map(bubble);
  if (run) {
    const texts = run.log.filter((e) => e.type === 'text').map((e) => e.text);
    const tools = run.log.filter((e) => e.type === 'tool').map((e) => e.text);
    const live = h('div', { class: 'msg assistant live' });
    if (texts.length) live.append(h('div', { class: 'msg-body', html: md(texts.join('\n\n')) }));
    live.append(h('div', { class: 'msg-working' }, h('i'), tools[tools.length - 1] || 'Thinking…'));
    items.push(live);
  }
  if (!items.length) {
    items.push(h('div', { class: 'chat-empty' },
      h('h3', {}, 'Talk it through'),
      h('p', {}, state.agent?.agent === 'paste'
        ? 'Copy-and-paste mode: each message becomes a prompt you take to any chat site, with your board and analysis included. Paste the reply back and it lands here.'
        : `This is ${agentLabel()} running in the Loom folder. It can read your board and images, look things up, import the passive tree, and change this app while you watch.`),
      h('div', { class: 'chat-ideas' }, ['What does my build still need for mapping?', 'Import the newest passive tree from Path of Building', 'Add a damage-type filter to the Flow view'].map((t) =>
        h('button', { type: 'button', class: 'idea', onclick: () => { input.value = t; input.focus(); } }, t)))));
  }
  const stick = log.scrollHeight - log.scrollTop - log.clientHeight < 80;
  log.replaceChildren(...items);
  if (stick || run) log.scrollTop = log.scrollHeight;
  $('#chat-stop').hidden = !run;
  $('#chat-send').disabled = !!state.run;
  $('#counsel-sub').textContent = state.run ? (state.run.kind === 'chat' ? 'Working…' : 'Busy analysing the board…') : state.agent?.agent === 'paste' ? 'You relay each message to a chat site' : `${agentLabel()}, working inside this folder`;
  paintPicker();
}

async function loadHistory() {
  const had = history.filter((m) => m.role === 'assistant').length;
  try { history = (await api('/api/chat')).messages; } catch { /* keep what we have */ }
  // a reply that lands while Counsel is closed puts a dot on its button
  if (had && history.filter((m) => m.role === 'assistant').length > had && document.body.classList.contains('no-counsel')) $('#btn-counsel')?.classList.add('unread');
  render();
}

const agentLabel = () => state.agent?.labels?.[state.agent.agent]?.label || 'Claude Code';

// The "run by" picker: Auto, or a specific agent. CLIs that are not installed are shown but disabled.
function paintPicker() {
  const sel = $('#agent-pick');
  const a = state.agent;
  if (!sel || !a) return;
  const opt = (value, text, ok = true) => h('option', { value, disabled: !ok }, text);
  const auto = `Auto: ${a.labels[a.choice === 'auto' ? a.agent : a.claude ? 'claude' : a.codex ? 'codex' : 'paste'].label}`;
  sel.replaceChildren(
    opt('auto', auto),
    opt('claude', `Claude Code${a.claude ? '' : ' (not installed)'}`, a.claude),
    opt('codex', `Codex, ChatGPT${a.codex ? '' : ' (not installed)'}`, a.codex),
    opt('paste', 'Copy and paste'));
  sel.value = a.choice;
  sel.title = `Who runs Analyse and Counsel. Now: ${a.labels[a.agent].label} (${a.labels[a.agent].plan}).`;
  sel.disabled = !!state.run;
}

async function sendMessage() {
  const text = input.value.trim();
  if (!text || state.run) return;
  if (state.agent?.agent === 'paste') {
    if (await openPaste('chat', text)) { input.value = ''; localStorage.removeItem('loom.draft'); await loadHistory(); log.scrollTop = log.scrollHeight; }
    return;
  }
  try {
    await api('/api/chat', { method: 'POST', body: { message: text } });
    history.push({ role: 'user', text });
    input.value = ''; localStorage.removeItem('loom.draft');
    render(); log.scrollTop = log.scrollHeight;
  } catch (e) { toast(e.message, 'bad'); }
}

export function initChat() {
  input.value = localStorage.getItem('loom.draft') || '';
  input.addEventListener('input', () => localStorage.setItem('loom.draft', input.value));
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); sendMessage(); } });
  form.addEventListener('submit', (e) => { e.preventDefault(); sendMessage(); });
  $('#chat-stop').onclick = () => api('/api/stop', { method: 'POST' }).catch((e) => toast(e.message, 'bad'));
  $('#chat-reset').onclick = async () => {
    if (history.length && !confirm('Start a new thread? This conversation will be forgotten (the board and analysis stay).')) return;
    try { await api('/api/chat/reset', { method: 'POST' }); history = []; render(); } catch (e) { toast(e.message, 'bad'); }
  };
  $('#agent-pick').onchange = async (e) => {
    try { state.agent = await api('/api/settings', { method: 'PUT', body: { agent: e.target.value } }); render(); toast(`Analyse and Counsel now run by ${agentLabel()}.`); } catch (err) { toast(err.message, 'bad'); paintPicker(); }
  };
  on('agent', render);
  on('run', (m) => { if (m?.kind === 'chat' && (m.ev.type === 'done' || m.ev.type === 'error')) { if (m.ev.type === 'error') toast(m.ev.text, 'bad'); loadHistory(); } else render(); });
  return loadHistory();
}
