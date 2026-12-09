// Shared state, a tiny event bus, and helpers used by every view.
export const clientId = Math.random().toString(36).slice(2, 10);
export const state = { board: null, analysis: null, readings: {}, trees: [], run: null, agent: null, view: 'board' };

const subs = new Map();
export const on = (type, fn) => { if (!subs.has(type)) subs.set(type, []); subs.get(type).push(fn); };
export const emit = (type, data) => (subs.get(type) || []).forEach((fn) => { try { fn(data); } catch (e) { console.error(e); } });

export async function api(url, { method = 'GET', body, raw } = {}) {
  const opt = { method, headers: {} };
  if (raw) { opt.body = raw.body; opt.headers['Content-Type'] = raw.type; }
  else if (body !== undefined) { opt.body = JSON.stringify(body); opt.headers['Content-Type'] = 'application/json'; }
  const r = await fetch(url, opt);
  const data = (r.headers.get('content-type') || '').includes('json') ? await r.json() : await r.text();
  if (!r.ok) throw new Error(data?.error || r.statusText || 'Request failed');
  return data;
}

export const uid = () => Math.random().toString(36).slice(2, 10);
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// h('div', { class: 'x', onclick: fn, dataset: { id: 1 } }, 'text', childNode)
export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v);
  }
  for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) el.append(kid);
  return el;
}

let saveTimer;
export function saveBoard() {
  emit('save-state', 'saving');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    try {
      state.board.updated = Date.now();
      await api('/api/board', { method: 'PUT', body: { clientId, board: state.board } });
      emit('save-state', 'saved');
    } catch (e) { emit('save-state', 'error'); toast(`Could not save: ${e.message}`, 'bad'); }
  }, 300);
}

// Words meant for the player: an agent's tool commands ("node tools/poe2db.mjs page …") become a plain offer.
export const forPlayer = (t) => String(t ?? '')
  .replace(/\b(run|use|try)\s+(?=`?node\s+tools\/)/gi, '')
  .replace(/`?\bnode\s+tools\/[^`;\n]*`?/g, '(Counsel can check this for you)')
  .replace(/(\(Counsel can check this for you\)[\s,;]*(and|or)?\s*)+/g, '(Counsel can check this for you) ')
  .replace(/\s{2,}/g, ' ').trim();

export function toast(text, kind = '', action = null) {
  const el = h('div', { class: `toast ${kind}`, role: 'status' }, text);
  if (action) el.append(h('button', { class: 'toast-act', type: 'button', onclick: () => { action.run(); el.remove(); } }, action.label));
  $('#toasts').append(el);
  const life = action ? 8000 : 4200;
  setTimeout(() => el.classList.add('out'), life);
  setTimeout(() => el.remove(), life + 600);
}

export function setView(view) {
  state.view = view;
  localStorage.setItem('loom.view', view);
  if (!location.hash.startsWith(`#${view}`)) history.replaceState(null, '', `#${view}`);
  $$('.view').forEach((v) => v.classList.toggle('on', v.id === `view-${view}`));
  $$('.tab').forEach((t) => t.classList.toggle('on', t.dataset.view === view));
  emit('view', view);
}

// minimal markdown for chat replies
export function md(src) {
  const inline = (s) => s
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[\s(])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>')
    .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  let html = '';
  String(src || '').split('```').forEach((block, i) => {
    if (i % 2) { html += `<pre><code>${esc(block.replace(/^\w*\r?\n/, ''))}</code></pre>`; return; }
    let inList = false;
    for (const line of esc(block).split('\n')) {
      const li = line.match(/^\s*(?:[-*•]|\d+[.)])\s+(.*)/);
      if (li) { if (!inList) { html += '<ul>'; inList = true; } html += `<li>${inline(li[1])}</li>`; continue; }
      if (inList) { html += '</ul>'; inList = false; }
      const hd = line.match(/^#{1,4}\s+(.*)/);
      if (hd) html += `<h4>${inline(hd[1])}</h4>`;
      else if (line.trim()) html += `<p>${inline(line)}</p>`;
    }
    if (inList) html += '</ul>';
  });
  return html;
}
