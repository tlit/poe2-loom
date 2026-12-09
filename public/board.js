// The Scrapbook: one surface of screenshots and notes about the build. Each card carries its era as a tag
// (zone 'pre' is today's game, 'one' is 1.0, with how sure the 1.0 card is), not as a place on the page.
import { state, api, saveBoard, on, emit, uid, h, $, $$, clamp, toast } from './core.js';

const KINDS = ['auto', 'skill', 'support', 'gear', 'passive', 'mechanic', 'other'];
const SOURCES = ['released', 'confirmed', 'leaked', 'rumour'];
const NEW_ZONE = 'one'; // 1.0 is upon us: what is added now is 1.0 unless tagged Today
const plane = $('#scrap-plane'), canvas = $('#scrap-canvas');
const dragLayer = $('#drag-layer');
const pointer = { x: 0, y: 0 };
let selected = null;
let busyDrag = false;

const cards = () => state.board.cards;
const topZ = () => cards().reduce((m, c) => Math.max(m, c.z || 0), 0);
const fileOf = (card) => (card.src || '').split('/').pop();
const readingOf = (card) => state.readings[fileOf(card)];

function overCanvas(x, y) {
  const r = canvas.getBoundingClientRect();
  return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
}

function fitPlanes() {
  let w = 0, ht = 0;
  for (const el of plane.children) { w = Math.max(w, el.offsetLeft + el.offsetWidth); ht = Math.max(ht, el.offsetTop + el.offsetHeight); }
  plane.style.minWidth = `${w + 160}px`;
  plane.style.minHeight = `${ht + 200}px`;
  const all = cards(), pre = all.filter((c) => c.zone === 'pre').length;
  canvas.classList.toggle('empty', all.length === 0);
  $('#scrap-count').textContent = all.length ? `${all.length} card${all.length === 1 ? '' : 's'}: ${pre} Today, ${all.length - pre} 1.0` : '';
}

// A board from the two-pane days kept today's cards on the left pane and 1.0's on the right, each placed in its own
// pane. On one surface the 1.0 cards move across, past the right edge of today's, so nothing lands on top of
// anything. Done once per board (the flag is saved with it).
function unify(board) {
  if (board.layout === 'scrapbook') return false;
  const pre = board.cards.filter((c) => c.zone !== 'one');
  const shift = pre.length ? Math.max(...pre.map((c) => (c.x || 0) + (c.w || 260))) + 120 : 0;
  for (const c of board.cards) if (c.zone === 'one') c.x = (c.x || 0) + shift;
  board.layout = 'scrapbook';
  delete board.split;
  return true;
}

function select(id) {
  selected = id;
  $$('.card').forEach((el) => el.classList.toggle('selected', el.dataset.id === id));
}

const removed = []; // cards taken off the board this session, newest last, so they can be put back
function removeCard(card) {
  state.board.cards = cards().filter((c) => c.id !== card.id);
  $(`.card[data-id="${card.id}"]`)?.remove();
  if (selected === card.id) selected = null;
  removed.push(card);
  fitPlanes(); saveBoard();
  toast(card.type === 'note' ? 'Note removed.' : 'Card removed.', '', { label: 'Undo', run: undoRemove });
  lastUndoToast = document.querySelector('#toasts .toast:last-child');
}
let lastUndoToast = null;
function undoRemove() {
  lastUndoToast?.remove(); lastUndoToast = null;
  const card = removed.pop();
  if (!card || cards().some((c) => c.id === card.id)) return;
  cards().push(card);
  plane.append(cardEl(card));
  select(card.id); fitPlanes(); saveBoard();
}

function cardEl(card) {
  const reading = readingOf(card);
  const kind = card.kind && card.kind !== 'auto' ? card.kind : reading?.type || 'auto';
  const el = h('div', {
    class: `card ${card.type === 'note' ? 'is-note' : 'is-image'} kind-${kind}${card.id === selected ? ' selected' : ''}`,
    dataset: { id: card.id },
    style: { left: `${card.x}px`, top: `${card.y}px`, width: `${card.w}px`, zIndex: card.z || 1 },
  });

  const kindChip = h('button', {
    class: 'chip chip-kind', title: 'What this is. Click to change (auto lets Claude decide)',
    onclick: () => { card.kind = KINDS[(KINDS.indexOf(card.kind || 'auto') + 1) % KINDS.length]; replace(card); saveBoard(); },
  }, card.kind && card.kind !== 'auto' ? card.kind : reading?.type ? `${reading.type}` : 'auto');
  // the era tag: which game the card is about. Click to switch
  const era = h('button', {
    class: `chip chip-era era-${card.zone === 'pre' ? 'pre' : 'one'}`, title: card.zone === 'pre' ? 'About the game today (pre-1.0). Click to mark it 1.0' : 'About 1.0. Click to mark it as today\'s game (pre-1.0)',
    onclick: () => { card.zone = card.zone === 'pre' ? 'one' : 'pre'; if (card.zone === 'one' && !card.source) card.source = 'confirmed'; replace(card); saveBoard(); },
  }, card.zone === 'pre' ? 'Today' : '1.0');
  const bar = h('div', { class: 'card-bar' }, era, card.type === 'note' ? h('span', { class: 'chip chip-note' }, 'note') : kindChip);
  if (card.zone === 'one') {
    bar.append(h('button', {
      class: `chip chip-src src-${card.source || 'confirmed'}`, title: 'How sure this is. Click to change',
      onclick: () => { card.source = SOURCES[(SOURCES.indexOf(card.source || 'confirmed') + 1) % SOURCES.length]; replace(card); saveBoard(); },
    }, card.source || 'confirmed'));
  }
  bar.append(h('span', { class: 'grip' }), h('button', { class: 'card-x', title: 'Remove (Delete)', 'aria-label': 'Remove this card', onclick: () => removeCard(card) }, '×'));
  el.append(bar);

  if (card.type === 'note') {
    const ta = h('textarea', { class: 'note-text', placeholder: 'Write a note: a patch-note line, a plan, a question…', spellcheck: false, value: card.text || '' });
    const grow = () => { ta.style.height = 'auto'; ta.style.height = `${ta.scrollHeight}px`; };
    ta.addEventListener('input', () => { card.text = ta.value; grow(); fitPlanes(); saveBoard(); });
    el.append(ta);
    requestAnimationFrame(grow);
  } else {
    const img = h('img', { src: card.src, draggable: false, alt: card.label || reading?.name || 'card image' });
    img.addEventListener('load', fitPlanes);
    img.addEventListener('dblclick', () => emit('lightbox', card.src));
    el.append(img);
    el.append(h('input', {
      class: 'card-label', value: card.label || '', placeholder: reading?.name || 'name…', spellcheck: false,
      oninput: (e) => { card.label = e.target.value; saveBoard(); },
    }));
  }

  const handle = h('div', { class: 'card-resize', title: 'Drag to resize' });
  handle.addEventListener('pointerdown', (e) => startResize(e, card, el));
  el.append(handle);

  el.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button, input, textarea, .card-resize')) { select(card.id); return; }
    startDrag(e, card, el);
  });
  return el;
}

function replace(card) {
  const old = $(`.card[data-id="${card.id}"]`);
  const fresh = cardEl(card);
  if (old && old.parentElement === plane) old.replaceWith(fresh);
  else { old?.remove(); plane.append(fresh); }
  fitPlanes();
  return fresh;
}

function startDrag(e, card, el) {
  if (e.button !== 0) return;
  e.preventDefault();
  select(card.id);
  const r = el.getBoundingClientRect();
  const off = { x: e.clientX - r.left, y: e.clientY - r.top };
  let moved = false;
  const move = (ev) => {
    if (!moved) {
      if (Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 4) return;
      moved = true; busyDrag = true;
      dragLayer.append(el);
      el.classList.add('dragging');
    }
    el.style.left = `${ev.clientX - off.x}px`;
    el.style.top = `${ev.clientY - off.y}px`;
  };
  const up = (ev) => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointercancel', up);
    if (!moved) return;
    busyDrag = false;
    const ok = ev.type !== 'pointercancel' && overCanvas(ev.clientX, ev.clientY);
    if (!ok) { el.classList.remove('dragging'); el.remove(); replace(card); return; } // dropped off the Scrapbook: it goes back
    const pr = plane.getBoundingClientRect();
    card.x = Math.max(0, Math.round(ev.clientX - off.x - pr.left));
    card.y = Math.max(0, Math.round(ev.clientY - off.y - pr.top));
    card.z = topZ() + 1;
    el.remove();
    replace(card);
    saveBoard();
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up, { once: true });
  window.addEventListener('pointercancel', up, { once: true });
}

function startResize(e, card, el) {
  e.preventDefault(); e.stopPropagation();
  const startX = e.clientX, startW = card.w;
  const move = (ev) => { card.w = clamp(Math.round(startW + ev.clientX - startX), 120, 1100); el.style.width = `${card.w}px`; };
  const up = () => { window.removeEventListener('pointermove', move); fitPlanes(); saveBoard(); };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up, { once: true });
  window.addEventListener('pointercancel', up, { once: true });
}

// ---------- adding things ----------
function spot(i = 0) {
  const pr = plane.getBoundingClientRect();
  const inside = overCanvas(pointer.x, pointer.y);
  const x = inside ? pointer.x - pr.left - 40 : 28 + canvas.scrollLeft + (cards().length % 6) * 30;
  const y = inside ? pointer.y - pr.top - 20 : 28 + canvas.scrollTop + (cards().length % 6) * 30;
  return { x: Math.max(8, Math.round(x + i * 30)), y: Math.max(8, Math.round(y + i * 30)) };
}

const naturalSize = (src) => new Promise((res) => { const im = new Image(); im.onload = () => res({ w: im.naturalWidth, h: im.naturalHeight }); im.onerror = () => res({ w: 300, h: 200 }); im.src = src; });

async function addImage(blob, i = 0) {
  if (!/^image\//.test(blob.type)) return toast('Only images can be dropped in the Scrapbook.', 'bad');
  const zone = NEW_ZONE, at = spot(i);
  try {
    const { src } = await api('/api/upload', { method: 'POST', raw: { body: blob, type: blob.type } });
    const size = await naturalSize(src);
    const card = { id: uid(), type: 'image', zone, src, x: at.x, y: at.y, w: clamp(Math.round(size.w * 0.6), 180, 340), label: '', kind: 'auto', z: topZ() + 1 };
    if (zone === 'one') card.source = 'confirmed';
    cards().push(card);
    plane.append(cardEl(card));
    select(card.id); fitPlanes(); saveBoard();
  } catch (e) { toast(`Upload failed: ${e.message}`, 'bad'); }
}

function addNote(text = '') {
  const zone = NEW_ZONE, at = spot();
  const card = { id: uid(), type: 'note', zone, x: at.x, y: at.y, w: 260, text, z: topZ() + 1 };
  if (zone === 'one') card.source = 'confirmed';
  cards().push(card);
  const el = cardEl(card);
  plane.append(el);
  select(card.id); fitPlanes(); saveBoard();
  if (!text) el.querySelector('textarea').focus();
}

function tidy() {
  // today's cards first, then 1.0's; within each, by kind with notes last
  const order = (c) => (c.zone === 'pre' ? 0 : 1000) + (c.type === 'note' ? 99 : KINDS.indexOf(c.kind && c.kind !== 'auto' ? c.kind : readingOf(c)?.type || 'auto'));
  const list = cards().slice().sort((a, b) => order(a) - order(b) || a.y - b.y || a.x - b.x);
  if (!list.length) return;
  const colW = 264, gap = 18, pad = 24;
  const cols = Math.max(1, Math.floor((canvas.clientWidth - pad * 2 + gap) / (colW + gap)));
  const heights = new Array(cols).fill(pad);
  for (const c of list) { c.w = colW; $(`.card[data-id="${c.id}"]`).style.width = `${colW}px`; }
  requestAnimationFrame(() => {
    for (const c of list) {
      const el = $(`.card[data-id="${c.id}"]`);
      const col = heights.indexOf(Math.min(...heights));
      c.x = pad + col * (colW + gap); c.y = heights[col];
      heights[col] += el.offsetHeight + gap;
      el.style.left = `${c.x}px`; el.style.top = `${c.y}px`;
    }
    canvas.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
    fitPlanes(); saveBoard();
  });
}

// ---------- wiring ----------
export function renderBoard() {
  if (busyDrag) return;
  if (unify(state.board)) saveBoard();
  plane.replaceChildren(...cards().map(cardEl));
  requestAnimationFrame(fitPlanes);
}

export function focusCard(id) {
  const el = $(`.card[data-id="${id}"]`);
  if (!el) return;
  select(id);
  el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' });
  el.classList.add('flash');
  setTimeout(() => el.classList.remove('flash'), 1400);
}

export function initBoard() {
  window.addEventListener('pointermove', (e) => { pointer.x = e.clientX; pointer.y = e.clientY; }, { passive: true });

  const cv = canvas;
  cv.addEventListener('dragover', (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; cv.classList.add('drop-target'); });
  cv.addEventListener('dragleave', () => cv.classList.remove('drop-target'));
  cv.addEventListener('drop', (e) => {
    e.preventDefault(); cv.classList.remove('drop-target');
    pointer.x = e.clientX; pointer.y = e.clientY;
    const files = [...e.dataTransfer.files].filter((f) => f.type.startsWith('image/'));
    if (files.length) files.forEach((f, i) => addImage(f, i));
    else {
      const text = e.dataTransfer.getData('text/plain');
      if (text) addNote(text); else toast('Nothing usable in that drop. Try saving the image first, or paste it.', 'bad');
    }
  });
  cv.addEventListener('pointerdown', (e) => { if (e.target === cv || e.target === plane) select(null); });
  cv.addEventListener('dblclick', (e) => { if (e.target === cv || e.target === plane) { pointer.x = e.clientX; pointer.y = e.clientY; addNote(); } });
  $('#scrap-note').addEventListener('click', () => addNote());
  // a file picker, for anyone who does not know they can paste or drag screenshots in
  $('#scrap-pick').addEventListener('click', () => {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*', multiple: true });
    input.onchange = () => [...input.files].forEach((f, i) => addImage(f, i));
    input.click();
  });
  $('#scrap-tidy').addEventListener('click', () => tidy());

  // the guide: open until the player closes it, and back from the ? How to use button
  const help = $('#scrap-help'), toggle = $('#scrap-help-toggle');
  const showHelp = (on) => { help.hidden = !on; toggle.classList.toggle('on', on); localStorage.setItem('loom.scrap.help', on ? '1' : '0'); };
  showHelp(localStorage.getItem('loom.scrap.help') !== '0');
  toggle.addEventListener('click', () => showHelp(help.hidden));
  $('#scrap-help-x').addEventListener('click', () => showHelp(false));

  document.addEventListener('paste', (e) => {
    if (state.view !== 'board') return;
    const typing = e.target.closest?.('input, textarea');
    const items = [...(e.clipboardData?.items || [])];
    const images = items.filter((i) => i.type.startsWith('image/')).map((i) => i.getAsFile()).filter(Boolean);
    if (images.length) { e.preventDefault(); images.forEach((f, i) => addImage(f, i)); return; }
    if (typing) return;
    const text = e.clipboardData?.getData('text/plain');
    if (text?.trim()) { e.preventDefault(); addNote(text.trim()); }
  });

  document.addEventListener('keydown', (e) => {
    if (state.view === 'board' && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.target.closest?.('input, textarea') && removed.length) { e.preventDefault(); undoRemove(); return; }
    if (state.view !== 'board' || !selected || e.target.closest?.('input, textarea')) return;
    if (e.key === 'Delete' || e.key === 'Backspace') { const c = cards().find((x) => x.id === selected); if (c) removeCard(c); }
  });

  const lb = $('#lightbox');
  on('lightbox', (src) => { lb.querySelector('img').src = src; lb.hidden = false; });
  lb.addEventListener('click', () => { lb.hidden = true; });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') lb.hidden = true; });

  on('board', renderBoard);
  on('readings', renderBoard);
  on('view', (v) => { if (v === 'board') requestAnimationFrame(fitPlanes); });
}
