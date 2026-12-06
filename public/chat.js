// Counsel: the chat with Claude Code. Messages go to the local server, which runs
// Claude headless inside this repo, so it can see the board and edit the app.
import { state, api, on, h, $, md, toast } from './core.js';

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
      h('h3', {}, 'Talk to Claude'),
      h('p', {}, 'This is Claude Code running in the Loom folder. It can read your board and images, look things up, import the passive tree, and change this app while you watch.'),
      h('div', { class: 'chat-ideas' }, ['What does my build still need for mapping?', 'Import the newest passive tree from Path of Building', 'Add a damage-type filter to the Flow view'].map((t) =>
        h('button', { type: 'button', class: 'idea', onclick: () => { input.value = t; input.focus(); } }, t)))));
  }
  const stick = log.scrollHeight - log.scrollTop - log.clientHeight < 80;
  log.replaceChildren(...items);
  if (stick || run) log.scrollTop = log.scrollHeight;
  $('#chat-stop').hidden = !run;
  $('#chat-send').disabled = !!state.run;
  $('#counsel-sub').textContent = state.claude ? (state.run ? (state.run.kind === 'chat' ? 'Working…' : 'Busy analysing the board…') : 'Claude Code, working inside this repo') : 'Claude Code CLI not found. See README.';
}

async function loadHistory() {
  try { history = (await api('/api/chat')).messages; } catch { /* keep what we have */ }
  render();
}

async function sendMessage() {
  const text = input.value.trim();
  if (!text || state.run) return;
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
    if (history.length && !confirm('Start a new thread? Claude will forget this conversation (the board and analysis stay).')) return;
    try { await api('/api/chat/reset', { method: 'POST' }); history = []; render(); } catch (e) { toast(e.message, 'bad'); }
  };
  on('run', (m) => { if (m?.kind === 'chat' && (m.ev.type === 'done' || m.ev.type === 'error')) { if (m.ev.type === 'error') toast(m.ev.text, 'bad'); loadHistory(); } else render(); });
  return loadHistory();
}
