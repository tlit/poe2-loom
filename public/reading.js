// The Reading strip: the build description and the 1.0 gotchas, shown above every view.
// Build shows analysis.verdict as paragraphs; Gotchas lists analysis.gotchas[] with workarounds.
import { state, on, emit, h, $, $$ } from './core.js';

const SEV = { wreck: 'Wreck', dent: 'Dent', rough: 'Rough' };
const SEV_HELP = { wreck: 'Wreck: breaks the build if it lands', dent: 'Dent: costs real damage or comfort, but the build survives', rough: 'Rough: a small loss or an annoyance' };
let tab = localStorage.getItem('loom.reading.tab') || 'build';
let open = localStorage.getItem('loom.reading.open') !== '0';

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

const SETTLED = /^\s*(safe|clear(ed)?|fixed|resolved|fine|ok|not an issue|non-issue)\b/i;
const rankOf = (g) => (SETTLED.test(String(g.status || '')) ? 10 : 0) + ({ wreck: 0, dent: 1, rough: 2 }[String(g.severity || '').toLowerCase()] ?? 3);
function gotchaEl(g, i) {
  const sev = String(g.severity || 'rough').toLowerCase();
  const row = (label, val, code) => (val ? h('div', { class: 'gotcha-row' }, h('span', { class: 'gotcha-k' }, label), code ? h('code', {}, val) : h('span', {}, val)) : null);
  // hovering a gotcha lights its nodes on the Flow chart, as hovering its crayon note does
  const ids = Array.isArray(g.nodes) ? g.nodes : [];
  return h('details', { class: `gotcha sev-${sev}${SETTLED.test(String(g.status || '')) ? ' settled' : ''}`, onmouseenter: () => ids.length && emit('gear-hover', ids), onmouseleave: () => ids.length && emit('gear-hover', null), onfocusin: () => ids.length && emit('gear-hover', ids), onfocusout: () => ids.length && emit('gear-hover', null) },
    h('summary', {},
      h('span', { class: 'gotcha-n' }, String(i + 1)),
      h('span', { class: 'gotcha-sev', title: SEV_HELP[sev] || '' }, SEV[sev] || sev),
      h('span', { class: 'gotcha-title' }, g.title || ''),
      h('span', { class: 'gotcha-status' }, g.status || 'unfilled')),
    row(/^\s*(changed|confirmed|hit)\b/i.test(String(g.status || '')) ? 'What changed' : 'Why unconfirmed', g.why),
    row('Confirm with', g.confirm, true),
    row('Workaround', g.workaround),
    row('Knock-on', g.knockOn));
}

function render() {
  const an = state.analysis;
  const el = $('#reading');
  if (!el) return;
  el.classList.toggle('closed', !open);
  const gs = an?.gotchas || [];
  $$('#reading-tabs button').forEach((b) => {
    b.classList.toggle('on', b.dataset.tab === tab);
    if (b.dataset.tab === 'gotchas') b.textContent = gs.length ? `Gotchas (${gs.length})` : 'Gotchas';
  });
  $('#reading-toggle').textContent = open ? 'Hide' : 'Show';
  $('#reading-title').textContent = an?.title || (an?.nodes?.length ? state.board?.name || 'The build' : 'No reading yet');
  const body = $('#reading-body');
  if (!an) { body.replaceChildren(h('p', { class: 'muted' }, 'Add cards to the board, then press Analyse.')); return; }
  if (tab === 'gotchas') {
    body.replaceChildren(gs.length
      ? h('div', { class: 'gotcha-list' }, ...gs.map((g, i) => ({ g, i })).sort((a, b) => rankOf(a.g) - rankOf(b.g)).map(({ g, i }) => gotchaEl(g, i)))
      : h('p', { class: 'muted' }, 'No gotchas recorded yet. Ask Counsel for the 1.0 unknowns that would break this build.'));
    if (an.gotchasNote) body.append(h('p', { class: 'reading-foot' }, an.gotchasNote));
  } else {
    body.replaceChildren(...paragraphs(an.verdict || 'The analysis has no description yet.'));
  }
}

function toggle(force) {
  open = force ?? !open;
  localStorage.setItem('loom.reading.open', open ? '1' : '0');
  render();
  window.dispatchEvent(new Event('resize')); // canvases below size themselves to the stage
}

export function initReading() {
  $$('#reading-tabs button').forEach((b) => {
    b.onclick = () => { tab = b.dataset.tab; localStorage.setItem('loom.reading.tab', tab); if (!open) toggle(true); else render(); };
  });
  $('#reading-toggle').onclick = () => toggle();
  on('analysis', render);
  render();
}
