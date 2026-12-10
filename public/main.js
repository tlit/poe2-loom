// Boot: load state, wire the top bar, and listen for live events from the server.
import { state, api, on, emit, h, $, $$, setView, saveBoard, toast, clientId, flushBoard } from './core.js';
import { initBoard, renderBoard, focusCard } from './board.js';
import { requireConnection } from './connect.js';
import { initFlow } from './flow.js';
import { initGear } from './gear.js';
import { initTree } from './tree.js';
import { initChat } from './chat.js';
import { initCodex, loadCodex } from './codex.js';
import { initReading } from './reading.js';
import { openPaste } from './paste.js';

async function loadBoard() { state.board = await api('/api/board'); $('#build-name').value = state.board.name || ''; emit('board'); }
async function loadAnalysis() {
  const r = await api('/api/analysis');
  state.analysis = r.analysis; state.readings = r.readings || {};
  emit('readings'); emit('analysis');
}

// Variants: branches of the build. The server broadcasts "variant" after any change and the page reloads.
async function loadVariants() {
  const v = await api('/api/variants');
  state.variants = v;
  const sel = $('#variant-pick');
  sel.replaceChildren(...v.variants.map((x) => h('option', { value: x.id }, x.id === 'main' ? `${x.name} · main` : x.name)));
  sel.value = v.active;
  // the picker shows a short face, not the name again (the name box beside it already shows it)
  const others = v.variants.length - 1;
  $('#variant-face-label').textContent = (v.active === 'main' ? 'Main' : 'Variant') + (others > 0 ? ` · ${v.variants.length}` : '');
  document.body.classList.toggle('on-variant', v.active !== 'main');
}
function initVariants() {
  const pick = $('#variant-pick');
  let browsing = false;
  const commit = async () => {
    browsing = false;
    if (!state.variants || pick.value === state.variants.active) return;
    try { await flushBoard(); await api('/api/variants/switch', { method: 'POST', body: { id: pick.value } }); }
    catch (err) { toast(err.message, 'bad'); loadVariants(); }
  };
  pick.addEventListener('keydown', (e) => {
    if (/^Arrow|^Page|^Home$|^End$/.test(e.key)) browsing = true;
    if (e.key === 'Enter') { e.preventDefault(); commit(); }
    if (e.key === 'Escape' && state.variants) { pick.value = state.variants.active; browsing = false; }
  });
  pick.onchange = () => { if (!browsing) commit(); };
  pick.addEventListener('blur', () => { if (browsing) commit(); });
  $('#variant-branch').onclick = () => {
    $('#branch-name').value = '';
    $('#branch-delete').hidden = !state.variants || state.variants.active === 'main';
    $('#dlg-branch').showModal();
    $('#branch-name').focus();
  };
  $('#branch-cancel').onclick = () => $('#dlg-branch').close();
  $('#branch-form').onsubmit = async (e) => {
    e.preventDefault();
    const name = $('#branch-name').value.trim();
    if (!name) return toast('Name the variant first.');
    try { await api('/api/variants', { method: 'POST', body: { name } }); $('#dlg-branch').close(); toast(`Branched into "${name}".`, 'good'); }
    catch (err) { toast(err.message, 'bad'); }
  };
  $('#branch-delete').onclick = async () => {
    const cur = state.variants?.variants.find((x) => x.id === state.variants.active);
    if (!cur || cur.id === 'main') return;
    if (!confirm(`Delete the variant "${cur.name}"? The main build is not touched.`)) return;
    try { await api(`/api/variants/${cur.id}`, { method: 'DELETE' }); $('#dlg-branch').close(); }
    catch (err) { toast(err.message, 'bad'); }
  };
}

function paintRun() {
  const busy = state.run?.kind === 'analyse';
  const btn = $('#btn-analyse');
  btn.classList.toggle('busy', busy);
  btn.disabled = !!state.run && !busy;
  $('#btn-analyse-label').textContent = busy ? 'Reading… (stop)' : 'Analyse';
}

function onRun(m) {
  const t = m.ev.type;
  if (t === 'start') state.run = { kind: m.kind, log: [] };
  else if (t === 'done' || t === 'error') {
    state.run = null;
    if (m.kind === 'analyse') { if (t === 'error') toast(m.ev.text, 'bad'); else { toast('The reading is ready.', 'good'); setView('flow'); } }
  } else if (state.run) state.run.log.push(m.ev);
  paintRun();
  emit('run', m);
}

async function analyse() {
  if (state.run?.kind === 'analyse') return api('/api/stop', { method: 'POST' });
  if (!state.board.cards.length && !Object.values(state.board.trees || {}).some((t) => t.allocated?.length)) return toast('Put something on the board first: drop or paste a screenshot.');
  if (state.agent?.agent === 'paste') { if (await openPaste('analyse')) setView('flow'); return; }
  try {
    await api('/api/analyse', { method: 'POST' });
    setView('flow');
  } catch (e) { toast(e.message, 'bad'); }
}

function connect() {
  let boot = null;
  const es = new EventSource('/api/events');
  es.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.type === 'hello') { if (boot && boot !== m.boot) location.reload(); boot = m.boot; }
    else if (m.type === 'reload') location.reload();
    else if (m.type === 'board') { if (m.origin !== clientId) loadBoard(); }
    else if (m.type === 'analysis') loadAnalysis();
    else if (m.type === 'trees') emit('trees-changed');
    else if (m.type === 'codex') loadCodex();
    else if (m.type === 'variant') location.reload();
    else if (m.type === 'settings') loadAgent();
    else if (m.type === 'run') onRun(m);
  };
}

async function loadAgent() { state.agent = (await api('/api/status')).agent; emit('agent'); }

async function boot() {
  initBoard(); initFlow(); initGear(); initReading(); initVariants();
  on('focus-card', (id) => requestAnimationFrame(() => focusCard(id)));
  on('save-state', (s) => { const el = $('#save-state'); el.textContent = s === 'error' ? 'not saved' : s; el.dataset.s = s; });

  $$('.tab').forEach((t) => { t.onclick = () => setView(t.dataset.view); });
  $('#btn-analyse').onclick = analyse;
  // Counsel is a drawer over the work up to 2100 px, closed until asked for, so the chart keeps the width;
  // × or Escape closes it. While it is open the chart fits in the room beside it.
  const drawer = () => matchMedia('(max-width: 2100px)').matches;
  const narrow = () => matchMedia('(max-width: 1600px)').matches;
  if (drawer() && localStorage.getItem('loom.counsel') !== '1') document.body.classList.add('no-counsel');
  $('#counsel-close').onclick = () => { document.body.classList.add('no-counsel'); localStorage.setItem('loom.counsel', '0'); window.dispatchEvent(new Event('resize')); $('#btn-counsel').focus(); };
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && drawer() && !document.body.classList.contains('no-counsel') && e.target.closest?.('#counsel')) $('#counsel-close').click(); });
  $('.skip-link').onclick = (e) => { e.preventDefault(); setView('flow'); requestAnimationFrame(() => $('#flow-canvas').focus()); };
  document.addEventListener('pointerdown', (e) => {
    // only a narrow window closes it on a click elsewhere; a wide one has room to keep it open beside the chart
    if (!narrow() || document.body.classList.contains('no-counsel') || e.target.closest('#counsel, #btn-counsel, .toast, dialog')) return;
    $('#counsel-close').click();
  });
  $('#btn-counsel').onclick = () => { const off = document.body.classList.toggle('no-counsel'); if (!off) $('#btn-counsel').classList.remove('unread'); localStorage.setItem('loom.counsel', off ? '0' : '1'); window.dispatchEvent(new Event('resize')); };
  if (localStorage.getItem('loom.counsel') === '0') document.body.classList.add('no-counsel');
  $('#build-name').addEventListener('input', (e) => { state.board.name = e.target.value; saveBoard(); });

  try { await loadVariants(); } catch { /* older server without variants: the picker stays empty */ }
  await loadBoard();
  await loadAnalysis();
  const status = await api('/api/status');
  state.agent = status.agent;
  state.run = status.run ? { kind: status.run.kind, log: status.run.log.filter((e) => e.type !== 'start') } : null;

  // the address names a view, and can name a node on the Flow chart: #flow?node=flame-breath
  const VIEWS = ['board', 'flow', 'tree'];
  const fromHash = () => {
    const [v, q] = location.hash.slice(1).split('?');
    const node = new URLSearchParams(q || '').get('node');
    return { v: VIEWS.includes(v) ? v : null, node };
  };
  const first = fromHash();
  const saved = localStorage.getItem('loom.view'); // (a view since retired, such as Range, falls back to the Scrapbook)
  setView(first.v || (VIEWS.includes(saved) ? saved : 'board'));
  if (first.node) setTimeout(() => emit('flow-select', first.node), 600);
  window.addEventListener('hashchange', () => { const { v, node } = fromHash(); if (v) setView(v); if (node) requestAnimationFrame(() => emit('flow-select', node)); });
  // the Codex first, on its own: the chart's art, the support gems and every poe2db link need it, and nothing
  // that fails later in start-up should keep it from loading
  initCodex().catch((e) => { console.error(e); toast(`The Codex did not start: ${e.message}`, 'bad'); });
  renderBoard();
  await Promise.all([initTree(), initChat()]);
  paintRun(); emit('run');
  connect();
  // nothing works without an AI to think: until one is signed in (or copy-and-paste chosen), the gate covers the page
  requireConnection().then(loadAgent).catch((e) => toast(`Could not check the AI sign-in: ${e.message}`, 'bad'));
}

// Toggle buttons say whether they are on, tabs say which is showing, and the panels say whether they are open,
// to screen readers as well as to the eye. Kept in step with the "on" classes the rest of the page already sets.
function syncAria() {
  for (const b of document.querySelectorAll('#flow-gear, #flow-notes, #flow-rings, #flow-details, #flow-era button, .reading [data-tab]')) b.setAttribute('aria-pressed', b.classList.contains('on') ? 'true' : 'false');
  for (const t of document.querySelectorAll('nav.tabs .tab')) { t.setAttribute('role', 'tab'); t.setAttribute('aria-selected', t.classList.contains('on') ? 'true' : 'false'); }
  $('#btn-counsel')?.setAttribute('aria-expanded', document.body.classList.contains('no-counsel') ? 'false' : 'true');
  $('#reading-toggle')?.setAttribute('aria-expanded', $('#reading')?.classList.contains('closed') ? 'false' : 'true');
}
let ariaRaf = 0;
new MutationObserver(() => { if (!ariaRaf) ariaRaf = requestAnimationFrame(() => { ariaRaf = 0; syncAria(); }); })
  .observe(document.body, { attributes: true, attributeFilter: ['class'], subtree: true });
syncAria();

boot().catch((e) => { console.error(e); toast(`Loom failed to start: ${e.message}`, 'bad'); });
