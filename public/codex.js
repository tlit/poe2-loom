// The Codex: every skill, support, unique and mechanic snapshotted from poe2db (data/codex.json).
// Any mention of one, anywhere on the page, becomes a link to its poe2db page with a tooltip card on hover.
import { api, esc, clamp, emit, toast } from './core.js';

let entries = [];          // [{ name, slug, url, kind, icon, eras }]
let bySlug = new Map();
let byName = new Map();    // lower-cased name -> entry
let pattern = null;
let observer = null;
let pop = null, showTimer = null, shownFor = null;

const SKIP = 'a, code, pre, textarea, input, select, option, script, style, svg, canvas, .codex-pop, .codex-link, [contenteditable], .no-codex';
const KIND = { skill: 'Skill gem', support: 'Support gem', unique: 'Unique', mechanic: 'Mechanic', item: 'Item' };
const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function index(codex) {
  entries = Object.values(codex?.entries || {});
  bySlug = new Map(entries.map((e) => [e.slug.toLowerCase(), e]));
  byName = new Map(entries.map((e) => [e.name.toLowerCase(), e]));
  const names = entries.map((e) => e.name).sort((a, b) => b.length - a.length).map(reEsc);
  // Whole names only, as written in game (case matters, so "snap" in a sentence is left alone). A plural s is allowed.
  pattern = names.length ? new RegExp(`(?<![\\w'’-])(${names.join('|')})(?=s?(?![\\w]))`, 'g') : null;
}

function linkText(node) {
  const text = node.nodeValue;
  pattern.lastIndex = 0;
  if (!pattern.test(text)) return;
  pattern.lastIndex = 0;
  const frag = document.createDocumentFragment();
  let last = 0, m;
  const inButton = !!node.parentElement.closest('button');
  while ((m = pattern.exec(text))) {
    const e = byName.get(m[1].toLowerCase());
    if (!e) continue;
    frag.append(text.slice(last, m.index));
    // Inside a button a real link would be invalid, so it is a hover-only span there.
    const el = document.createElement(inButton ? 'span' : 'a');
    el.className = 'codex-link';
    el.dataset.codex = e.slug;
    el.dataset.kind = e.kind;
    if (!inButton) { el.href = e.url; el.target = '_blank'; el.rel = 'noopener'; }
    el.textContent = m[1];
    frag.append(el);
    last = m.index + m[1].length;
  }
  frag.append(text.slice(last));
  node.replaceWith(frag);
}

function linkify(root) {
  if (!pattern || !root.isConnected) return;
  if (root.nodeType === Node.TEXT_NODE) { if (root.parentElement && !root.parentElement.closest(SKIP)) linkText(root); return; }
  if (root.nodeType !== Node.ELEMENT_NODE || root.closest(SKIP)) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.nodeValue.length > 2 && !n.parentElement.closest(SKIP) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT),
  });
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  nodes.forEach(linkText);
}

function quiet(fn) { // change the page without the observer reacting to our own edits
  observer?.disconnect();
  try { fn(); } finally { observer?.observe(document.body, { childList: true, subtree: true, characterData: true }); }
}

function relink() {
  quiet(() => {
    document.querySelectorAll('.codex-link').forEach((el) => el.replaceWith(el.textContent));
    document.body.normalize();
    linkify(document.body);
  });
}

// ---------- tooltip card ----------
// poe2db sometimes hands over raw floats (0.57142857142857%): round them to two places for reading
const tidy = (t) => String(t ?? '').replace(/\d+\.\d{3,}/g, (m) => String(+(+m).toFixed(2)));
const val = (t) => esc(tidy(t)).replace(/\{\{(.*?)\}\}/g, '<b>$1</b>');
function lineHtml(l, fresh) {
  if (l.c === 'sep') return '<div class="tip-sep"></div>';
  const mark = fresh ? ' is-new' : '';
  if (l.c === 'prop') {
    const i = l.t.indexOf(': ');
    return `<div class="cx-prop${mark}">${i > 0 ? `${esc(tidy(l.t.slice(0, i)))}: <b>${esc(tidy(l.t.slice(i + 2)))}</b>` : esc(tidy(l.t))}</div>`;
  }
  if (l.c === 'req') return `<div class="cx-prop">${esc(l.t)}</div>`;
  if (l.c === 'desc') return `<div class="cx-desc">${val(l.t)}</div>`;
  if (l.c === 'flavour') return `<div class="tip-flavour">${esc(l.t)}</div>`;
  if (l.c === 'qhead') return `<div class="cx-prop cx-qhead">${esc(l.t)}</div>`;
  return `<div class="tip-line cx-${l.c}${mark}">${val(l.t)}</div>`;
}

export function cardHtml(e) {
  const one = e.eras.one, pre = e.eras.pre, cur = one || pre;
  const plain = (l) => (l.t || '').replace(/[{}]/g, '');
  const before = one && pre ? new Set(pre.lines.map(plain)) : null;
  const after = one && pre ? new Set(one.lines.map(plain)) : null;
  const gone = before ? pre.lines.filter((l) => l.t && l.c !== 'flavour' && !after.has(plain(l))) : [];
  const changed = before ? one.lines.some((l) => l.t && !before.has(plain(l))) || gone.length > 0 : false;
  const body = cur.lines.map((l) => lineHtml(l, !!before && !!l.t && l.c !== 'flavour' && !before.has(plain(l)))).join('');
  const stamp = (era, s) => `<span class="cx-era era-${era}">${era === 'one' ? '1.0' : 'Pre-1.0'} · ${esc(s.version)}</span>`;
  return `<div class="tip-head">${e.icon ? `<img class="cx-icon" src="${esc(e.icon)}" alt="">` : ''}<div><div class="tip-name">${esc(e.name)}</div>` +
    `<div class="tip-kind">${esc(cur.type || KIND[e.kind] || '')}${cur.type && KIND[e.kind] && !cur.type.includes(KIND[e.kind].split(' ')[0]) ? ` · ${KIND[e.kind]}` : ''}</div></div></div>` +
    `<div class="cx-body">${body}</div>` +
    (gone.length ? `<div class="tip-sep"></div><div class="cx-prop cx-qhead">Before 1.0 (${esc(pre.version)})</div>${gone.map((l) => `<div class="tip-line cx-gone">${val(l.t)}</div>`).join('')}` : '') +
    `<div class="tip-sep"></div><div class="tip-meta">${stamp(one ? 'one' : 'pre', cur)}` +
    (before ? `<span>${changed ? 'changed since pre-1.0' : 'unchanged since pre-1.0'}</span>` : '') +
    `<span>poe2db ↗</span></div>`;
}

function entryFor(el) {
  const link = el.closest?.('[data-codex], a[href]');
  if (!link || link.closest('.codex-pop')) return [null, null];
  if (link.dataset.codex) return [bySlug.get(link.dataset.codex.toLowerCase()), link];
  const m = link.getAttribute('href').match(/^https?:\/\/(?:www\.)?poe2db\.tw\/\w+\/([^?#]+)/);
  if (!m) return [null, null];
  let slug = m[1]; try { slug = decodeURIComponent(slug); } catch { /* keep */ }
  return [bySlug.get(slug.toLowerCase()), link];
}

function show(e, link) {
  shownFor = link;
  pop.style.setProperty('--c', `var(--cx-${e.kind}, var(--gold))`);
  pop.innerHTML = cardHtml(e);
  pop.hidden = false;
  const r = link.getBoundingClientRect(), w = pop.offsetWidth, hgt = pop.offsetHeight;
  const below = r.bottom + 8 + hgt <= innerHeight - 8, above = r.top - 8 - hgt >= 8;
  pop.style.left = `${clamp(r.left + r.width / 2 - w / 2, 8, innerWidth - w - 8)}px`;
  pop.style.top = `${below ? r.bottom + 8 : above ? r.top - 8 - hgt : clamp(r.top - hgt / 2, 8, Math.max(8, innerHeight - hgt - 8))}px`;
  if (!below && !above) { // no room above or below: sit beside the link instead
    const right = r.right + 10 + w <= innerWidth - 8;
    pop.style.left = `${right ? r.right + 10 : Math.max(8, r.left - 10 - w)}px`;
  }
}
function hide() { clearTimeout(showTimer); shownFor = null; if (pop) pop.hidden = true; }

// A fetch that fails (Loom restarting as the page loads) is tried again, rather than leaving the chart without
// its art and links until the next reload.
let retry = null;
export async function loadCodex(tries = 0) {
  clearTimeout(retry);
  try { index(await api('/api/codex')); } catch (err) {
    if (!byName.size) index(null);
    console.error('Codex did not load', err);
    // say so once, so a chart without its art is never a mystery
    if (tries === 2) toast(`The Codex did not load (${err.message}). Retrying; icons and poe2db links are missing until it does.`, 'bad');
    if (tries < 20) retry = setTimeout(() => loadCodex(tries + 1), Math.min(500 * 2 ** tries, 10000));
    return;
  }
  relink();
  emit('codex-loaded');
}

// Every Codex entry, for pickers
export const codexEntries = () => [...byName.values()];
export const codexByName = (name) => byName.get(String(name || '').trim().toLowerCase()) || null;
const cardLines = (e) => (e?.eras?.one || e?.eras?.pre)?.lines || [];

// Skills an item grants, read off its card ("Grants Skill: Level 2 Wildwood's Gifts").
export function grantsOf(e) {
  return cardLines(e).map((l) => /^Grants Skill:\s*(?:Level\s+(\d+)\s+)?(.+?)\s*$/i.exec(l.t || '')).filter(Boolean)
    .map((m) => ({ skill: m[2], level: m[1] ? Number(m[1]) : null, entry: codexByName(m[2]) }));
}

// Chart nodes a granted skill shows up as: nodes named after the skill, or nodes whose name its card
// describes (Wildwood's Gifts' card is all about "Ancient Blooms"). Short or generic names are skipped.
export function grantTargets(grant, nodes, itemNode) {
  const skill = grant.skill.toLowerCase();
  const text = cardLines(grant.entry).map((l) => l.t || '').join(' ').toLowerCase().replace(/\{\{|\}\}/g, '');
  const stem = (s) => s.toLowerCase().replace(/[^a-z' ]/g, ' ').replace(/\s+/g, ' ').trim().replace(/s$/, '');
  return nodes.filter((n) => {
    if (!n?.label || n === itemNode || n.type === 'payoff' || n.type === 'gap') return false;
    const l = n.label.toLowerCase();
    if (l.includes(skill)) return true;
    const st = stem(n.label);
    return st.length >= 6 && st.includes(' ') && text.includes(st);
  });
}

// Every item-to-skill grant in a chart: [{ item, entry, grant, targets }]
export function grantLinks(nodes) {
  const out = [];
  for (const n of nodes || []) {
    if (!n?.label) continue;
    for (const e of codexIn(n.label).filter((x) => x.kind === 'unique' || x.kind === 'item')) {
      for (const g of grantsOf(e)) out.push({ item: n, entry: e, grant: g, targets: grantTargets(g, nodes, n) });
    }
  }
  return out;
}

// Codex entries named in a piece of text, in the order they appear (longest name wins where names overlap).
export function codexIn(text) {
  if (!pattern || !text) return [];
  const out = [];
  for (const m of String(text).matchAll(pattern)) {
    const e = byName.get(m[1].toLowerCase());
    if (e && !out.includes(e)) out.push(e);
  }
  return out;
}

export async function initCodex() {
  pop = document.createElement('div');
  pop.className = 'tip codex-pop';
  pop.hidden = true;
  document.body.append(pop);

  document.addEventListener('mouseover', (ev) => {
    const [e, link] = entryFor(ev.target);
    if (!e) return;
    if (link === shownFor) return;
    clearTimeout(showTimer);
    showTimer = setTimeout(() => { if (link.isConnected) show(e, link); }, 90);
  });
  document.addEventListener('mouseout', (ev) => {
    const [, link] = entryFor(ev.target);
    if (link && !link.contains(ev.relatedTarget)) hide();
  });
  // the keyboard gets the same card: tabbing onto a Codex link shows it, tabbing away hides it
  let touchAt = 0;
  document.addEventListener('pointerdown', (ev) => { if (ev.pointerType !== 'mouse') touchAt = Date.now(); }, true);
  document.addEventListener('focusin', (ev) => {
    if (Date.now() - touchAt < 800) return;
    const [e, link] = entryFor(ev.target);
    if (e && link !== shownFor) show(e, link);
  });
  document.addEventListener('focusout', (ev) => {
    const [, link] = entryFor(ev.target);
    if (link && link === shownFor) hide();
  });
  document.addEventListener('click', (ev) => {
    if (!matchMedia('(hover: none)').matches) return;
    const [e, link] = entryFor(ev.target);
    if (!e || link === shownFor) return;
    ev.preventDefault(); show(e, link);
  }, true);
  document.addEventListener('scroll', hide, true);
  document.addEventListener('mousedown', hide, true);
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') hide(); });

  let pending = new Set(), raf = 0;
  observer = new MutationObserver((muts) => {
    for (const m of muts) {
      if (m.type === 'characterData') pending.add(m.target);
      else m.addedNodes.forEach((n) => pending.add(n));
    }
    if (shownFor && !shownFor.isConnected) hide();
    if (!raf) raf = requestAnimationFrame(() => {
      raf = 0;
      const batch = [...pending]; pending = new Set();
      quiet(() => batch.forEach(linkify));
    });
  });
  await loadCodex();
}
