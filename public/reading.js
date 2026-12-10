// The Reading bar, above every view: one slim line with the build's title and its loose ends as warning badges.
// Clicking the title or a badge drops the full reading down over the view: the build description, then the
// loose ends, a tab each. It folds away on a click elsewhere or Escape.
//   Gotchas   analysis.gotchas[]   unconfirmed 1.0 changes that would hurt the build, with workarounds
//   Gaps      analysis.gaps[]      missing pieces in the build as planned
//   Untapped  analysis.untapped[]  resources or mechanics the build has but never spends
//   Suggestions analysis.suggestions[]  what Loom would add to an empty slot or socket. Nothing goes in until
//             the player presses Add; Not now sets one aside, Undo takes the last one added back out.
// Each loose end can be handed to Counsel to research and resolve; the player may add what they know first.
import { state, on, emit, h, $, $$, settled, api, toast } from './core.js';
import { askCounsel } from './chat.js';
import { looseNote, pinNoteTip, pinnedNote } from './flow-notes.js';

const SEV = { wreck: 'Wreck', dent: 'Dent', rough: 'Rough', high: 'High', medium: 'Medium', low: 'Low' };
const SEV_HELP = {
  wreck: 'Wreck: breaks the build if it lands', dent: 'Dent: costs real damage or comfort, but the build survives', rough: 'Rough: a small loss or an annoyance',
  high: 'High: matters a lot', medium: 'Medium: worth sorting out', low: 'Low: minor',
};
const RANK = { wreck: 0, high: 0, dent: 1, medium: 1, rough: 2, low: 2 };
const TABS = {
  gotchas: { kind: 'gotcha', label: 'Gotchas', one: 'Gotcha', sev: 'severity', empty: 'No gotchas recorded yet. Ask Counsel for the 1.0 unknowns that would break this build.' },
  gaps: { kind: 'gap', label: 'Gaps', one: 'Gap', sev: 'severity', empty: 'No gaps: the reading found nothing missing.' },
  untapped: { kind: 'untapped', label: 'Untapped', one: 'Untapped', sev: 'value', empty: 'Nothing untapped yet. Analyse again, or ask Counsel what the build makes and never spends (flask charges, Power Charges, spare Spirit).' },
  suggestions: { kind: 'suggestion', label: 'Suggestions', one: 'Suggestion', sev: 'value', empty: 'No suggestions: every slot the plan needs is filled. Analyse again after changing the board, or ask Counsel what it would add.' },
};
const GLYPH = { gotcha: '⚠', gap: '⚠', untapped: '◆', suggestion: '✚' };

// What Add would put in, in plain words, from the suggestion's "add" block.
function addsOf(x) {
  const a = x.add && typeof x.add === 'object' ? x.add : {};
  const list = (v) => (Array.isArray(v) ? v : []);
  const label = (id) => (state.analysis?.nodes || []).find((n) => n.id === id)?.label || list(a.nodes?.add ?? a.nodes).find((n) => n?.id === id)?.label || id;
  return [
    ...list(a.nodes?.add ?? a.nodes).filter((n) => n?.label).map((n) => `${n.label} on the chart${n.summary ? `: ${n.summary}` : ''}`),
    ...list(a.supports).filter((s) => s?.name).map((s) => `${s.name} socketed in ${label(s.node)}`),
    ...list(a.gear).filter((g) => g?.name).map((g) => `${g.name} in the ${g.slot} slot${g.note ? ` (${g.note})` : ''}`),
    ...list(a.edges?.add ?? a.edges).filter((e) => e?.from && e?.to).map((e) => `link ${label(e.from)} → ${label(e.to)}${e.kind ? ` (${e.kind})` : ''}`),
  ];
}

async function suggestionDo(x, i, action) {
  try {
    if (action === 'undo') {
      await api('/api/suggestion/undo', { method: 'POST', body: {} });
      toast(`Took "${x.title}" back out.`);
      return;
    }
    const r = await api('/api/suggestion', { method: 'POST', body: { index: i, title: x.title, action } });
    if (action === 'add') toast(`Added: ${(r.lines || []).join(' ') || x.title}`, '', { label: 'Undo', run: () => suggestionDo(x, i, 'undo') });
  } catch (e) { toast(e.message || String(e), 'bad'); }
}
let tab = localStorage.getItem('loom.reading.tab') || 'build';
let open = false; // the drop-down starts folded: the bar's badges carry the warnings

// Blank lines split paragraphs. A paragraph whose first line begins "Unknowns" becomes a
// small-caps heading with one bullet per remaining line.
function paragraphs(text) {
  const blocks = String(text || '').split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
  return blocks.map((b) => {
    const lines = b.split('\n').map((l) => l.trim()).filter(Boolean);
    if (/^unknowns\b/i.test(lines[0]) && lines.length > 1) {
      return h('div', { class: 'reading-unknowns' }, h('h3', {}, lines[0]), h('ul', {}, ...lines.slice(1).map((l) => h('li', {}, l))));
    }
    return h('p', {}, lines.join(' '));
  });
}

// The rows under each kind's title, in reading order.
function rowsOf(kind, x) {
  const ideas = Array.isArray(x.ideas) ? x.ideas : [];
  if (kind === 'gotcha') return [
    [/^\s*(changed|confirmed|hit)\b/i.test(String(x.status || '')) ? 'What changed' : 'Why unconfirmed', x.why],
    ['Confirm with', x.confirm, true], ['Workaround', x.workaround], ['Knock-on', x.knockOn]];
  if (kind === 'untapped') return [['What goes unspent', x.detail], ...ideas.map((t, i) => [i ? '' : 'Ways to spend it', t])];
  if (kind === 'suggestion') return [['Why', x.detail], ...addsOf(x).map((t, k) => [k ? '' : (x.status === 'added' ? 'Added' : 'Add puts in'), t])];
  return [['Detail', x.detail]];
}

function itemEl(kind, x, i, sevKey) {
  const sev = String(x[sevKey] || (kind === 'gotcha' ? 'rough' : 'medium')).toLowerCase();
  const done = settled(x.status);
  const row = ([label, val, code]) => (val ? h('div', { class: 'gotcha-row' }, h('span', { class: 'gotcha-k' }, label), code ? h('code', {}, val) : h('span', {}, val)) : null);
  // hovering a loose end lights its nodes on the Flow chart, as hovering its crayon note does
  const ids = Array.isArray(x.nodes) ? x.nodes : [];
  const lit = (on) => ids.length && emit('gear-hover', on ? ids : null);
  const res = x.resolution?.summary ? h('div', { class: 'gotcha-row resolution' }, h('span', { class: 'gotcha-k' }, 'Counsel found'), h('span', {}, x.resolution.summary)) : null;
  const ask = h('button', { type: 'button', class: 'btn-mini ask-counsel', title: 'Ask Counsel to research this and propose a change. You choose whether it is applied.', onclick: (e) => {
    e.preventDefault(); e.stopPropagation();
    // the same card as the note on the Flow chart, pinned beside this row, with the box to write to Counsel
    if (pinnedNote()?.id === `${kind}:${i}`) return;
    const btn = e.currentTarget;
    pinNoteTip(looseNote(kind, i, x), btn, [btn.closest('summary')?.getBoundingClientRect()].filter(Boolean), askCounsel);
  } }, done ? 'Ask again' : 'Ask Counsel');
  const act = (label, action, tip, cls = '') => h('button', { type: 'button', class: `btn-mini ${cls}`, title: tip, onclick: (e) => { e.preventDefault(); e.stopPropagation(); suggestionDo(x, i, action); } }, label);
  const acts = kind !== 'suggestion' ? []
    : x.status === 'added' ? [act('Undo', 'undo', 'Take the last added suggestion back out of the build')]
    : x.status === 'declined' ? [act('Bring back', 'reopen', 'Put this suggestion back on the list')]
    : [act('Add', 'add', 'Put this into the build: the chart, sockets and Gear panel', 'suggest-add'), act('Not now', 'decline', 'Set this suggestion aside')];
  return h('details', { class: `gotcha loose-${kind} sev-${sev}${done ? ' settled' : ''}`, onmouseenter: () => lit(true), onmouseleave: () => lit(false), onfocusin: () => lit(true), onfocusout: () => lit(false) },
    h('summary', {},
      h('span', { class: 'gotcha-n' }, String(i + 1)),
      h('span', { class: 'gotcha-sev', title: SEV_HELP[sev] || '' }, (kind === 'untapped' || kind === 'suggestion') && SEV[sev] ? `${SEV[sev]} value` : SEV[sev] || sev),
      h('span', { class: 'gotcha-title' }, x.title || ''),
      h('span', { class: 'gotcha-status' }, x.status === 'declined' ? 'not now' : x.status || (kind === 'gotcha' ? 'unfilled' : 'open')),
      ...acts,
      ask),
    ...rowsOf(kind, x).map(row),
    res);
}

function render() {
  const an = state.analysis;
  const el = $('#reading');
  if (!el) return;
  el.classList.toggle('closed', !open);
  if (tab !== 'build' && !TABS[tab]) tab = 'build';
  $$('#reading-tabs button').forEach((b) => {
    b.classList.toggle('on', b.dataset.tab === tab);
    const t = TABS[b.dataset.tab];
    if (!t) return;
    const list = an?.[b.dataset.tab] || [];
    const live = list.filter((x) => x && !settled(x.status));
    const left = live.length;
    // the worst open item sets how loud the badge is
    const worst = Math.min(9, ...live.map((x) => RANK[String(x[t.sev] || '').toLowerCase()] ?? 3));
    b.className = `warn-badge kind-${t.kind}${left ? '' : ' none'}${left && worst === 0 ? ' hot' : ''}${b.dataset.tab === tab && open ? ' on' : ''}`;
    b.replaceChildren(h('span', { class: 'wb-glyph', 'aria-hidden': 'true' }, GLYPH[t.kind] || '⚠'), h('b', {}, String(left)), ` ${left === 1 ? t.one : t.label}`);
    b.title = list.length ? `${left} open of ${list.length}${left && worst === 0 ? `, including ${t.kind === 'gotcha' ? 'a wreck' : 'a high one'}` : ''}. Click to read them` : `No ${t.label.toLowerCase()}`;
  });
  $('#reading-toggle').textContent = open ? '▴' : '▾';
  $('#reading-toggle').title = open ? 'Fold the reading away (Esc)' : 'Open the full reading';
  $('#reading-title').textContent = an?.title || (an?.nodes?.length ? state.board?.name || 'The build' : 'No reading yet');
  $('#reading-title').classList.toggle('on', open && tab === 'build');
  const body = $('#reading-body');
  if (!an) { body.replaceChildren(h('p', { class: 'muted' }, 'Add screenshots and notes to the Scrapbook, then press Analyse.')); return; }
  const t = TABS[tab];
  if (t) {
    const list = (an[tab] || []).filter((x) => x && typeof x === 'object');
    const rank = (x) => (settled(x.status) ? 10 : 0) + (RANK[String(x[t.sev] || '').toLowerCase()] ?? 3);
    body.replaceChildren(list.length
      ? h('div', { class: 'gotcha-list' }, ...list.map((x, i) => ({ x, i })).sort((a, b) => rank(a.x) - rank(b.x)).map(({ x, i }) => itemEl(t.kind, x, i, t.sev)))
      : h('p', { class: 'muted' }, t.empty));
    if (tab === 'gotchas' && an.gotchasNote) body.append(h('p', { class: 'reading-foot' }, an.gotchasNote));
  } else {
    body.replaceChildren(...paragraphs(an.verdict || 'The analysis has no description yet.'));
  }
}

function toggle(force) {
  open = force ?? !open;
  render();
}
// a badge or the title opens the drop-down on its tab; the one already showing folds it away
function pick(which) {
  if (open && tab === which) return toggle(false);
  tab = which; localStorage.setItem('loom.reading.tab', tab);
  toggle(true);
}

// Open the strip on one tab (the Flow side panel uses this to show a loose end in full).
export function showLooseEnds(which) {
  if (TABS[which]) { tab = which; localStorage.setItem('loom.reading.tab', tab); }
  if (!open) toggle(true); else render();
}

export function initReading() {
  $$('#reading-tabs button').forEach((b) => { b.onclick = () => pick(b.dataset.tab); });
  $('#reading-title').onclick = () => pick('build');
  $('#reading-toggle').onclick = () => toggle();
  // folds away on a click anywhere else (a dialog opened from it, such as Ask Counsel, leaves it be) or Escape
  document.addEventListener('pointerdown', (e) => { if (open && !e.target.closest('#reading, dialog, .fnote-tip')) toggle(false); }, true);
  document.addEventListener('keydown', (e) => { if (open && e.key === 'Escape' && !document.querySelector('dialog[open]') && !pinnedNote()) toggle(false); });
  on('analysis', render);
  on('run', (m) => { if (!m?.ev || m.ev.type === 'start' || m.ev.type === 'done' || m.ev.type === 'error') render(); });
  render();
}
